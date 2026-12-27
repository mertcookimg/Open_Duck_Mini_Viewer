// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { MainModule, MjData, MjModel } from "@mujoco/mujoco";
import type { PolicyManifest } from "./protocol";

/** Addresses are resolved by name, independently of the viewer's joint order. */
export class ModelMap {
  readonly qpos: number[];
  readonly qvel: number[];
  readonly actuators: number[];
  readonly gyro: number;
  readonly accelerometer: number;
  readonly footBodies: [number, number];
  readonly floorBody: number;
  readonly baseQpos: number;
  readonly baseQvel: number;

  constructor(mj: MainModule, model: MjModel, config: PolicyManifest) {
    const id = (type: number, name: string) => {
      const found = mj.mj_name2id(model, type, name);
      if (found < 0) throw new Error(`Required simulation object is missing: ${name}`);
      return found;
    };
    const obj = mj.mjtObj;
    const joints = config.jointNames.map((name) => id(obj.mjOBJ_JOINT.value, name));
    this.qpos = joints.map((joint) => model.jnt_qposadr[joint]);
    this.qvel = joints.map((joint) => model.jnt_dofadr[joint]);
    this.actuators = config.jointNames.map((name, i) => {
      const actuator = id(obj.mjOBJ_ACTUATOR.value, name);
      if (model.actuator_trnid[actuator * 2] !== joints[i]) {
        throw new Error(`Actuator/joint mismatch: ${name}`);
      }
      return actuator;
    });
    const sensor = (name: string) => {
      const index = id(obj.mjOBJ_SENSOR.value, name);
      if (model.sensor_dim[index] !== 3) throw new Error(`Expected 3-axis sensor: ${name}`);
      return model.sensor_adr[index] as number;
    };
    this.gyro = sensor(config.gyroSensor);
    this.accelerometer = sensor(config.accelerometerSensor);
    this.footBodies = config.footBodies.map((name) => id(obj.mjOBJ_BODY.value, name)) as [
      number,
      number,
    ];
    this.floorBody = id(obj.mjOBJ_BODY.value, config.floorBody);
    const root = id(obj.mjOBJ_BODY.value, config.rootBody);
    const freeJoint = model.body_jntadr[root];
    if (freeJoint < 0 || model.jnt_type[freeJoint] !== 0) {
      throw new Error("The walking scene must have a floating base.");
    }
    this.baseQpos = model.jnt_qposadr[freeJoint];
    this.baseQvel = model.jnt_dofadr[freeJoint];
  }

  /** Copy out of the MuJoCo heap in policy order, including for pose transitions. */
  jointPositions(data: MjData): number[] {
    const qpos = data.qpos;
    return this.qpos.map((address) => qpos[address]);
  }

  contactState(model: MjModel, data: MjData) {
    const touching: [boolean, boolean] = [false, false];
    const counts = [0, 0];
    const positions: [[number, number, number], [number, number, number]] = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    const contacts = data.contact;
    try {
      for (let i = 0; i < data.ncon; i++) {
        const contact = contacts.get(i);
        if (!contact) continue;
        try {
          const a = model.geom_bodyid[contact.geom1];
          const b = model.geom_bodyid[contact.geom2];
          for (let foot = 0; foot < 2; foot++) {
            if (
              (a === this.floorBody && b === this.footBodies[foot]) ||
              (b === this.floorBody && a === this.footBodies[foot])
            ) {
              touching[foot] = true;
              counts[foot]++;
              for (let axis = 0; axis < 3; axis++) positions[foot][axis] += contact.pos[axis];
            }
          }
        } finally {
          contact.delete();
        }
      }
    } finally {
      contacts.delete();
    }
    for (let foot = 0; foot < 2; foot++) {
      for (let axis = 0; axis < 3; axis++) {
        positions[foot][axis] = counts[foot]
          ? positions[foot][axis] / counts[foot]
          : data.xpos[this.footBodies[foot] * 3 + axis];
      }
    }
    return { touching, positions };
  }
}
