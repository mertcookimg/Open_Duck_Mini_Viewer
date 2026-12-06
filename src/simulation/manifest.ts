// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { PolicyManifest } from "./protocol";

function invalid(field: string): never {
  throw new Error(`Invalid walking model configuration: ${field}.`);
}

function isName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isAssetPath(value: unknown): value is string {
  return (
    isName(value) &&
    value === value.trim() &&
    !/[\\:?#%\u0000-\u001f]/.test(value) &&
    value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..")
  );
}

function isNumbers(value: unknown, length?: number): value is number[] {
  return (
    Array.isArray(value) &&
    (length === undefined || value.length === length) &&
    value.every((number) => typeof number === "number" && Number.isFinite(number))
  );
}

/** Validate downloaded JSON before loading large runtimes or constructing native objects. */
export function parsePolicyManifest(value: unknown): PolicyManifest {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    invalid("expected an object");
  const config = value as Record<string, unknown>;
  if (config.schemaVersion !== 1) invalid("unsupported schemaVersion");
  for (const key of ["modelFile", "sceneFile"]) {
    if (!isAssetPath(config[key])) invalid(`${key} must be a relative asset path`);
  }
  if (
    !Array.isArray(config.files) ||
    !config.files.every(isAssetPath) ||
    new Set(config.files).size !== config.files.length ||
    !config.files.some((path) => path === config.sceneFile)
  )
    invalid("files must contain unique relative paths including sceneFile");
  if (
    !Array.isArray(config.jointNames) ||
    config.jointNames.length === 0 ||
    !config.jointNames.every(isName) ||
    new Set(config.jointNames).size !== config.jointNames.length
  )
    invalid("jointNames must contain unique names");
  const jointCount = config.jointNames.length;
  if (!isNumbers(config.defaultTargets, jointCount))
    invalid("defaultTargets must match jointNames");
  if (!isNumbers(config.initialQpos) || config.initialQpos.length < 7)
    invalid("initialQpos must be finite");
  for (const key of ["timestep", "maxMotorVelocity"]) {
    if (typeof config[key] !== "number" || !Number.isFinite(config[key]) || config[key] <= 0) {
      invalid(`${key} must be positive and finite`);
    }
  }
  for (const key of ["decimation", "phasePeriod"]) {
    if (typeof config[key] !== "number" || !Number.isSafeInteger(config[key]) || config[key] < 1) {
      invalid(`${key} must be a positive integer`);
    }
  }
  if (!Number.isFinite((config.timestep as number) * (config.decimation as number))) {
    invalid("control period must be finite");
  }
  for (const key of ["actionScale", "jointVelocityScale"]) {
    if (typeof config[key] !== "number" || !Number.isFinite(config[key]))
      invalid(`${key} must be finite`);
  }
  if (!isNumbers(config.accelerometerBias, 3))
    invalid("accelerometerBias must contain three finite values");
  if (!isNumbers(config.commandLimits, 3) || config.commandLimits.some((limit) => limit < 0)) {
    invalid("commandLimits must contain three nonnegative finite values");
  }
  // Three-axis gyro/accel, seven commands, six per-joint vectors, contacts and phase.
  if (config.observationSize !== 6 * jointCount + 17)
    invalid("observationSize does not match the policy contract");
  for (const key of [
    "inputName",
    "outputName",
    "gyroSensor",
    "accelerometerSensor",
    "floorBody",
    "rootBody",
  ]) {
    if (!isName(config[key])) invalid(`${key} must be a nonempty name`);
  }
  if (
    !Array.isArray(config.footBodies) ||
    config.footBodies.length !== 2 ||
    !config.footBodies.every(isName)
  ) {
    invalid("footBodies must contain two names");
  }
  return value as PolicyManifest;
}
