// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";

test("full project and third-party notices are served under the deployment path", async ({
  request,
}) => {
  const project = await request.get("./licenses/LICENSE.txt");
  const notices = await request.get("./licenses/THIRD-PARTY-NOTICES.txt");
  expect(project.ok()).toBe(true);
  expect(notices.ok()).toBe(true);
  expect(project.headers()["content-type"]).toContain("text/plain");
  expect(notices.headers()["content-type"]).toContain("text/plain");
  expect(await project.text()).toContain("Apache License");
  const text = await notices.text();
  expect(text).toContain("onnxruntime-web@");
  expect(text).toContain("@mujoco/mujoco@");
  expect(text).toContain("react@");
  expect(text).toContain("three@");
  expect(text).toContain("Permission is hereby granted, free of charge");
  expect(text).toContain("The above copyright notice and this permission notice");
});
