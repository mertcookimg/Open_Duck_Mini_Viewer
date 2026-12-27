// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import loadMujoco, { type MainModule, type MjModel, type MjData } from "@mujoco/mujoco";
import mujocoWasmUrl from "@mujoco/mujoco/mujoco.wasm?url";
import * as ort from "onnxruntime-web/wasm";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { LookTarget } from "../types";
import { describeRunState, type RunState } from "./runState";
import type { MotionName } from "../robot/motions";
import type { WalkingPolicy } from "./policy";
import { ModelMap } from "./modelMap";
import { MotorController } from "./motorController";
import { parsePolicyManifest } from "./manifest";
import type { PolicyManifest, SimulationTelemetry } from "./protocol";

const DEG = 180 / Math.PI;
const triplet = (array: ArrayLike<number>, offset: number): [number, number, number] => [
  array[offset],
  array[offset + 1],
  array[offset + 2],
];

async function fetchFile(root: string, path: string): Promise<Uint8Array> {
  const response = await fetch(new URL(path, root));
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status}).`);
  return new Uint8Array(await response.arrayBuffer());
}

async function prepareScene(
  root: string,
  files: readonly string[],
  progress: (message: string) => void,
) {
  const mj = await loadMujoco({ locateFile: () => new URL(mujocoWasmUrl, import.meta.url).href });
  mj.FS.mkdirTree("/duck", 0o777);
  const remaining = [...files];
  let loaded = 0;
  // Keep one of the four download slots available for the policy and its runtime.
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      let path: string | undefined;
      while ((path = remaining.shift()) !== undefined) {
        const bytes = await fetchFile(root, path);
        const fullPath = `/duck/${path}`;
        mj.FS.mkdirTree(fullPath.slice(0, fullPath.lastIndexOf("/")), 0o777);
        mj.FS.writeFile(fullPath, bytes);
        progress(`Loading robot assets ${++loaded}/${files.length}…`);
      }
    }),
  );
  return mj;
}

async function preparePolicy(root: string, modelFile: string) {
  // Single-threaded SIMD works on plain GitHub Pages without COOP/COEP headers.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { wasm: new URL(ortWasmUrl, import.meta.url).href };
  return ort.InferenceSession.create(await fetchFile(root, modelFile), {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
}

/** DOM-free engine, also exercised directly by numerical browser parity tests. */
export class WalkingEngine {
  private readonly mj: MainModule;
  readonly model: MjModel;
  readonly data: MjData;
  readonly config: PolicyManifest;
  readonly policy: WalkingPolicy;
  private readonly motors: MotorController;
  private readonly map: ModelMap;
  private readonly session: ort.InferenceSession;
  private disposed = false;
  inferenceMs = 0;
  inferenceCount = 0;
  lastObservation: Float32Array = new Float32Array();
  lastAction: Float32Array = new Float32Array();

  private constructor(
    mj: MainModule,
    model: MjModel,
    config: PolicyManifest,
    session: ort.InferenceSession,
  ) {
    this.mj = mj;
    this.model = model;
    this.config = config;
    this.session = session;
    this.map = new ModelMap(mj, model, config);
    this.motors = new MotorController(config, () => this.map.jointPositions(this.data));
    this.policy = this.motors.policy;
    this.data = new mj.MjData(model);
    try {
      this.reset();
    } catch (error) {
      this.data.delete();
      throw error;
    }
  }

  static async load(
    assetRoot: string,
    progress: (message: string) => void = () => {},
  ): Promise<WalkingEngine> {
    progress("Loading model configuration…");
    const config = parsePolicyManifest(
      JSON.parse(new TextDecoder().decode(await fetchFile(assetRoot, "manifest.json"))),
    );
    progress("Loading MuJoCo and ONNX Runtime…");
    // Start both runtimes after manifest validation. Wait for both results so
    // a session that finishes after a failed scene can still be released.
    const [scene, policy] = await Promise.allSettled([
      prepareScene(assetRoot, config.files, progress),
      preparePolicy(assetRoot, config.modelFile),
    ]);
    if (policy.status === "rejected") throw policy.reason;
    const session = policy.value;
    let model: MjModel | undefined;
    try {
      if (scene.status === "rejected") throw scene.reason;
      const mj = scene.value;
      model = mj.MjModel.from_xml_path(`/duck/${config.sceneFile}`);
      const options = model.opt;
      try {
        options.timestep = config.timestep;
      } finally {
        options.delete();
      }
      if (
        !session.inputNames.includes(config.inputName) ||
        !session.outputNames.includes(config.outputName)
      ) {
        throw new Error("The ONNX model does not match its input/output configuration.");
      }
      return new WalkingEngine(mj, model, config, session);
    } catch (error) {
      try {
        await session.release();
      } finally {
        model?.delete();
      }
      throw error;
    }
  }

  reset(): void {
    this.mj.mj_resetData(this.model, this.data);
    if (this.data.qpos.length !== this.config.initialQpos.length)
      throw new Error("Initial pose/model size mismatch.");
    this.data.qpos.set(this.config.initialQpos);
    this.motors.reset();
    this.writeTargets();
    this.mj.mj_forward(this.model, this.data);
    this.lastObservation = new Float32Array();
    this.lastAction = new Float32Array();
    this.inferenceMs = 0;
  }

  private writeTargets(): void {
    const ctrl = this.data.ctrl;
    this.map.actuators.forEach((actuator, i) => {
      ctrl[actuator] = this.policy.targets[i];
    });
  }

  /** A motion controls motors under gravity/contact, with no policy inference. */
  startMotion(name: MotionName): boolean {
    if (!this.motors.startMotion(name, this.data.time)) return false;
    this.inferenceMs = 0;
    this.writeTargets();
    return true;
  }

  setVelocity(vx: number, vy: number, wz: number): void {
    if (this.motors.setVelocity(vx, vy, wz)) this.writeTargets();
  }

  setPoseOverrides(overrides: Record<string, number> | null): void {
    this.motors.setPoseOverrides(overrides);
    if (overrides !== null) this.inferenceMs = 0;
    this.writeTargets();
  }

  setLook(target: LookTarget | null): void {
    this.motors.gaze.setTarget(target);
  }

  /** Center the robot without changing its pose, activity or simulation clock. */
  resetOdom(): void {
    const offset = this.map.baseQpos;
    const qpos = this.data.qpos;
    const [w, x, y, z] = [qpos[offset + 3], qpos[offset + 4], qpos[offset + 5], qpos[offset + 6]];
    const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
    const c = Math.cos(yaw / 2);
    const s = Math.sin(yaw / 2);
    qpos[offset] = qpos[offset + 1] = 0;
    // Left-multiply by the inverse world yaw; preserve roll/pitch and height.
    qpos.set([c * w + s * z, c * x + s * y, c * y - s * x, c * z - s * w], offset + 3);
    const velocityOffset = this.map.baseQvel;
    const vx = this.data.qvel[velocityOffset];
    const vy = this.data.qvel[velocityOffset + 1];
    // Free-joint translation is in world axes; angular velocity is local.
    this.data.qvel[velocityOffset] = Math.cos(yaw) * vx + Math.sin(yaw) * vy;
    this.data.qvel[velocityOffset + 1] = -Math.sin(yaw) * vx + Math.cos(yaw) * vy;
    this.data.qacc_warmstart.fill(0);
    this.mj.mj_forward(this.model, this.data);
  }

  async step(): Promise<void> {
    const previousTime = this.data.time;
    for (let i = 0; i < this.config.decimation; i++) this.mj.mj_step(this.model, this.data);
    if (
      this.data.time <= previousTime ||
      !(this.data.qpos as Float64Array).every(Number.isFinite)
    ) {
      throw new Error(
        "Physics became unstable. Retry Physics Simulation to reload the starting pose.",
      );
    }
    await this.motors.advance(this.data.time, this.inferFromSensors);
    this.writeTargets();
  }

  private inferFromSensors = async (): Promise<Float32Array> => {
    const { sensordata, qvel } = this.data;
    this.lastObservation = this.policy.observe({
      gyro: triplet(sensordata, this.map.gyro),
      accelerometer: triplet(sensordata, this.map.accelerometer),
      positions: this.map.jointPositions(this.data),
      velocities: this.map.qvel.map((address) => qvel[address]),
      contacts: this.map.contactState(this.model, this.data).touching,
    });
    this.lastAction = await this.infer(this.lastObservation);
    return this.lastAction;
  };

  /** Separate inference allows comparison against saved native observations. */
  async infer(observation: Float32Array): Promise<Float32Array> {
    const input = new ort.Tensor("float32", observation, [1, this.config.observationSize]);
    const start = performance.now();
    let result: Record<string, ort.Tensor> | undefined;
    try {
      result = await this.session.run({ [this.config.inputName]: input });
      this.inferenceMs = performance.now() - start;
      this.inferenceCount++;
      return Float32Array.from(result[this.config.outputName].data as Float32Array);
    } finally {
      input.dispose();
      if (result) Object.values(result).forEach((tensor) => tensor.dispose());
    }
  }

  snapshot(runState: RunState, realTimeFactor: number): SimulationTelemetry {
    const qpos = this.data.qpos;
    const offset = this.map.baseQpos;
    const position = triplet(qpos, offset);
    const quaternion: [number, number, number, number] = [
      qpos[offset + 3],
      qpos[offset + 4],
      qpos[offset + 5],
      qpos[offset + 6],
    ];
    const [w, x, y, z] = quaternion;
    const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * DEG;
    const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))) * DEG;
    const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * DEG;
    const { moving, joints, motion, poseOverrides, controller } = this.motors.snapshot();
    const contacts = this.map.contactState(this.model, this.data);
    const { state, mode } = describeRunState(runState, moving);
    return {
      t: this.data.time,
      mode,
      joints,
      imu: {
        roll_deg: roll,
        pitch_deg: pitch,
        yaw_deg: yaw,
        accel_g: triplet(this.data.sensordata, this.map.accelerometer).map((v) => v / 9.81) as [
          number,
          number,
          number,
        ],
        gyro_dps: triplet(this.data.sensordata, this.map.gyro).map((v) => v * DEG) as [
          number,
          number,
          number,
        ],
      },
      battery: null,
      system: null,
      motion,
      poseOverrides,
      feet: contacts.touching,
      footPositions: contacts.positions,
      basePose: { position, quaternion },
      odom: { x_m: position[0], y_m: position[1], yaw_deg: yaw },
      simulation: {
        state,
        controller,
        realTimeFactor,
        inferenceMs: this.inferenceMs,
        inferenceCount: this.inferenceCount,
        simTime: this.data.time,
      },
    };
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    try {
      await this.session.release();
    } finally {
      this.data.delete();
      this.model.delete();
    }
  }
}
