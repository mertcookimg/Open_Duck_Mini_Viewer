// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import loadMujoco, { type MainModule, type MjModel, type MjData } from "@mujoco/mujoco";
import mujocoWasmUrl from "@mujoco/mujoco/mujoco.wasm?url";
import * as ort from "onnxruntime-web/wasm";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { Command, SimulationStatus, Telemetry } from "../types";
import { MOTIONS } from "../robot/motions";
import { JOINTS_BY_NAME } from "../robot/joints";
import { WalkingPolicy } from "./policy";
import { ModelMap } from "./modelMap";
import { hasVelocityInput } from "./commandQueue";
import { parsePolicyManifest } from "./manifest";
import type { PolicyManifest } from "./protocol";

const DEG = 180 / Math.PI;
type MotionName = Extract<Command, { kind: "motion" }>["name"];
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

/** DOM-free engine, also exercised directly by numerical browser parity tests. */
export class WalkingEngine {
  private readonly mj: MainModule;
  readonly model: MjModel;
  readonly data: MjData;
  readonly config: PolicyManifest;
  readonly policy: WalkingPolicy;
  private readonly map: ModelMap;
  private readonly session: ort.InferenceSession;
  private disposed = false;
  inferenceMs = 0;
  inferenceCount = 0;
  private motionName: MotionName | null = null;
  private motionStart = 0;
  private motionFrom = new Float64Array();
  private antennaFrom: [number, number] = [0, 0];
  private antennas: [number, number] = [0, 0];
  private poseOverrides: Record<string, number> | null = null;
  private poseFrom = new Float64Array();
  private poseAntennas: [number, number] = [0, 0];
  private lookTarget: { yaw_deg: number; pitch_deg: number } | null = null;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookWeight = 0;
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
    this.policy = new WalkingPolicy(config);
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
    // Single-threaded SIMD works on plain GitHub Pages without COOP/COEP headers.
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = { wasm: new URL(ortWasmUrl, import.meta.url).href };
    const mj = await loadMujoco({ locateFile: () => new URL(mujocoWasmUrl, import.meta.url).href });
    mj.FS.mkdirTree("/duck", 0o777);
    let loaded = 0;
    // Bounded network concurrency avoids flooding mobile connections.
    const remaining = [...config.files];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        let path: string | undefined;
        while ((path = remaining.shift()) !== undefined) {
          const bytes = await fetchFile(assetRoot, path);
          const fullPath = `/duck/${path}`;
          mj.FS.mkdirTree(fullPath.slice(0, fullPath.lastIndexOf("/")), 0o777);
          mj.FS.writeFile(fullPath, bytes);
          progress(`Loading robot assets ${++loaded}/${config.files.length}…`);
        }
      }),
    );
    const model = mj.MjModel.from_xml_path(`/duck/${config.sceneFile}`);
    let session: ort.InferenceSession | undefined;
    try {
      const options = model.opt;
      options.timestep = config.timestep;
      options.delete();
      progress("Preparing the official walking policy…");
      session = await ort.InferenceSession.create(await fetchFile(assetRoot, config.modelFile), {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      if (
        !session.inputNames.includes(config.inputName) ||
        !session.outputNames.includes(config.outputName)
      ) {
        throw new Error("The ONNX model does not match its input/output configuration.");
      }
      return new WalkingEngine(mj, model, config, session);
    } catch (error) {
      try {
        await session?.release();
      } finally {
        model.delete();
      }
      throw error;
    }
  }

  reset(): void {
    this.motionName = null;
    this.poseOverrides = null;
    this.antennas = [0, 0];
    this.lookTarget = null;
    this.lookYaw = this.lookPitch = this.lookWeight = 0;
    this.mj.mj_resetData(this.model, this.data);
    if (this.data.qpos.length !== this.config.initialQpos.length)
      throw new Error("Initial pose/model size mismatch.");
    this.data.qpos.set(this.config.initialQpos);
    this.policy.reset();
    this.writeTargets();
    this.mj.mj_forward(this.model, this.data);
    this.lastObservation = new Float32Array();
    this.lastAction = new Float32Array();
    this.inferenceMs = 0;
  }

  private writeTargets(): void {
    this.map.actuators.forEach((actuator, i) => {
      this.data.ctrl[actuator] = this.policy.targets[i];
    });
  }

  /** A motion controls motors under gravity/contact, with no policy inference. */
  startMotion(name: MotionName): boolean {
    if (this.policy.commands.slice(0, 3).some((value) => Math.abs(value) > 0.001)) return false;
    this.motionName = name;
    this.poseOverrides = null;
    this.motionStart = this.data.time;
    this.motionFrom = Float64Array.from(this.map.qpos, (address) => this.data.qpos[address]);
    this.antennaFrom = [...this.antennas];
    this.policy.targets.set(this.motionFrom);
    this.inferenceMs = 0;
    this.writeTargets();
    return true;
  }

  setVelocity(vx: number, vy: number, wz: number): void {
    const moving = hasVelocityInput(vx, vy, wz);
    if (moving && (this.motionName || this.poseOverrides !== null)) this.resumePolicy();
    this.policy.setVelocity(vx, vy, wz);
  }

  private resumePolicy(): void {
    // Re-enter from the actual current pose, including after a fall.
    this.motionName = null;
    this.poseOverrides = null;
    this.policy.reset();
    this.policy.targets.set(this.map.qpos.map((address) => this.data.qpos[address]));
    this.antennas = [0, 0];
    this.writeTargets();
  }

  /** Editing controls physical motors; untouched joints hold their entry pose. */
  setPoseOverrides(overrides: Record<string, number> | null): void {
    if (overrides === null) {
      if (this.poseOverrides !== null) this.resumePolicy();
      return;
    }
    if (this.poseOverrides === null) {
      this.poseFrom = Float64Array.from(this.map.qpos, (address) => this.data.qpos[address]);
      this.poseAntennas = [...this.antennas];
      this.policy.targets.set(this.poseFrom);
    }
    this.motionName = null;
    this.policy.setVelocity(0, 0, 0);
    this.poseOverrides = Object.fromEntries(
      Object.entries(overrides)
        .filter(([name, angle]) => Object.hasOwn(JOINTS_BY_NAME, name) && Number.isFinite(angle))
        .map(([name, angle]) => {
          const limits = JOINTS_BY_NAME[name];
          return [name, Math.max(limits.min_deg, Math.min(limits.max_deg, angle))];
        }),
    );
    this.inferenceMs = 0;
    this.writeTargets();
  }

  setLook(target: { yaw_deg: number; pitch_deg: number } | null): void {
    this.lookTarget =
      target && Number.isFinite(target.yaw_deg) && Number.isFinite(target.pitch_deg)
        ? {
            yaw_deg: Math.max(-70, Math.min(70, target.yaw_deg)),
            pitch_deg: Math.max(-25, Math.min(30, target.pitch_deg)),
          }
        : null;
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
    const freeJoint = Array.from(this.model.jnt_qposadr).indexOf(offset);
    const velocityOffset = this.model.jnt_dofadr[freeJoint];
    const vx = this.data.qvel[velocityOffset];
    const vy = this.data.qvel[velocityOffset + 1];
    // Free-joint translation is in world axes; angular velocity is local.
    this.data.qvel[velocityOffset] = Math.cos(yaw) * vx + Math.sin(yaw) * vy;
    this.data.qvel[velocityOffset + 1] = -Math.sin(yaw) * vx + Math.cos(yaw) * vy;
    this.data.qacc_warmstart.fill(0);
    this.mj.mj_forward(this.model, this.data);
  }

  private samplePose(): void {
    const maxDelta = this.config.maxMotorVelocity * this.config.timestep * this.config.decimation;
    this.config.jointNames.forEach((name, i) => {
      const degrees = this.poseOverrides![name];
      const target = degrees === undefined ? this.poseFrom[i] : degrees / DEG;
      this.policy.targets[i] = Math.max(
        this.policy.targets[i] - maxDelta,
        Math.min(this.policy.targets[i] + maxDelta, target),
      );
    });
    this.antennas = ["left_antenna", "right_antenna"].map(
      (name, i) => this.poseOverrides![name] ?? this.poseAntennas[i],
    ) as [number, number];
  }

  private applyLook(previousTargets: Float64Array): void {
    // Match Animation's 0.18 smoothing at 30 Hz, using simulation time here.
    const dt = this.config.timestep * this.config.decimation;
    const smooth = 1 - Math.pow(1 - 0.18, dt * 30);
    if (this.lookTarget) {
      this.lookYaw += (this.lookTarget.yaw_deg - this.lookYaw) * smooth;
      this.lookPitch += (this.lookTarget.pitch_deg - this.lookPitch) * smooth;
      this.lookWeight += (1 - this.lookWeight) * smooth;
    } else {
      this.lookWeight *= 1 - smooth;
    }
    if (this.lookWeight < 0.001) return;
    const gaze: Record<string, number> = {
      head_yaw: this.lookYaw,
      neck_pitch: this.lookPitch * 0.4,
      head_pitch: this.lookPitch * 0.6,
    };
    const maxDelta = this.config.maxMotorVelocity * dt;
    this.config.jointNames.forEach((name, i) => {
      if (gaze[name] === undefined || this.poseOverrides?.[name] !== undefined) return;
      const desired =
        this.policy.targets[i] * (1 - this.lookWeight) + (gaze[name] / DEG) * this.lookWeight;
      this.policy.targets[i] = Math.max(
        previousTargets[i] - maxDelta,
        Math.min(previousTargets[i] + maxDelta, desired),
      );
    });
  }

  private sampleMotion(): void {
    const motion = MOTIONS[this.motionName!];
    const elapsed = this.data.time - this.motionStart;
    const weight = Math.max(0, Math.min(1, elapsed / Math.max(motion.blend_in_s, 1e-3)));
    const pose = motion.sample(elapsed);
    const maxDelta = this.config.maxMotorVelocity * this.config.timestep * this.config.decimation;
    this.config.jointNames.forEach((name, i) => {
      const target = this.motionFrom[i] * (1 - weight) + ((pose[name] ?? 0) / DEG) * weight;
      this.policy.targets[i] = Math.max(
        this.policy.targets[i] - maxDelta,
        Math.min(this.policy.targets[i] + maxDelta, target),
      );
    });
    // The upstream physical model has no antenna actuators. Preserve the CAD
    // motion for those two decorative joints without inventing physical sensors.
    this.antennas = ["left_antenna", "right_antenna"].map(
      (name, i) => this.antennaFrom[i] * (1 - weight) + (pose[name] ?? 0) * weight,
    ) as [number, number];
  }

  async step(): Promise<void> {
    const previousTime = this.data.time;
    for (let i = 0; i < this.config.decimation; i++) this.mj.mj_step(this.model, this.data);
    if (
      this.data.time <= previousTime ||
      Array.from(this.data.qpos as Float64Array).some((v) => !Number.isFinite(v))
    ) {
      throw new Error(
        "Physics became unstable. Retry Physics Simulation to reload the starting pose.",
      );
    }
    const previousTargets = Float64Array.from(this.policy.targets);
    if (this.poseOverrides !== null) {
      this.samplePose();
      this.applyLook(previousTargets);
      this.writeTargets();
      return;
    }
    if (this.motionName) {
      this.sampleMotion();
      this.applyLook(previousTargets);
      this.writeTargets();
      return;
    }
    this.lastObservation = this.policy.observe({
      gyro: triplet(this.data.sensordata, this.map.gyro),
      accelerometer: triplet(this.data.sensordata, this.map.accelerometer),
      positions: this.map.qpos.map((address) => this.data.qpos[address]),
      velocities: this.map.qvel.map((address) => this.data.qvel[address]),
      contacts: this.map.contactState(this.model, this.data).touching,
    });
    this.lastAction = await this.infer(this.lastObservation);
    this.policy.acceptAction(this.lastAction);
    this.applyLook(previousTargets);
    this.writeTargets();
  }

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

  snapshot(state: SimulationStatus["state"], realTimeFactor: number, estop = false): Telemetry {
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
    const moving = this.policy.commands.slice(0, 3).some((v) => Math.abs(v) > 0.001);
    const contacts = this.map.contactState(this.model, this.data);
    return {
      t: this.data.time,
      mode: estop ? "estop" : state === "running" ? (moving ? "walking" : "standing") : "idle",
      joints: [
        ...this.config.jointNames.map((name, i) => ({
          name,
          angle_deg: qpos[this.map.qpos[i]] * DEG,
          target_deg: this.policy.targets[i] * DEG,
          temperature_c: null,
        })),
        ...["left_antenna", "right_antenna"].map((name, i) => ({
          name,
          angle_deg: this.antennas[i],
          target_deg: this.antennas[i],
          temperature_c: null,
        })),
      ],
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
      motion: this.motionName,
      poseOverrides: this.poseOverrides === null ? null : { ...this.poseOverrides },
      feet: contacts.touching,
      footPositions: contacts.positions,
      basePose: { position, quaternion },
      odom: { x_m: position[0], y_m: position[1], yaw_deg: yaw },
      simulation: {
        state,
        controller: this.poseOverrides !== null ? "pose" : this.motionName ? "motion" : "policy",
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
