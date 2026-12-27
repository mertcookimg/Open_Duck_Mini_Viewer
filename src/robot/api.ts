// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command, JointConfig } from "../types";
import { robot } from "./backend.ts";
import { JOINTS } from "./joints.ts";

export async function sendCommand(cmd: Command): Promise<void> {
  robot.applyCommand(cmd);
}

export async function fetchJointConfigs(): Promise<JointConfig[]> {
  return JOINTS.map((joint) => ({ ...joint }));
}
