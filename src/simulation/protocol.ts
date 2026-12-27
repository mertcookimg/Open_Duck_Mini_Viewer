// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command, SimulationStatus, Telemetry } from "../types";

export type SimulationTelemetry = Telemetry & { simulation: SimulationStatus };

export type WorkerRequest =
  | { type: "initialize"; assetRoot: string }
  | { type: "command"; command: Command };

export type WorkerResponse =
  | { type: "progress"; message: string }
  | { type: "snapshot"; telemetry: SimulationTelemetry }
  | { type: "ready" }
  | { type: "error"; message: string };

export interface PolicyManifest {
  schemaVersion: number;
  modelFile: string;
  sceneFile: string;
  files: string[];
  jointNames: string[];
  timestep: number;
  decimation: number;
  actionScale: number;
  jointVelocityScale: number;
  accelerometerBias: [number, number, number];
  phasePeriod: number;
  maxMotorVelocity: number;
  commandLimits: [number, number, number];
  observationSize: number;
  inputName: string;
  outputName: string;
  initialQpos: number[];
  defaultTargets: number[];
  gyroSensor: string;
  accelerometerSensor: string;
  footBodies: [string, string];
  floorBody: string;
  rootBody: string;
}
