// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { Fragment, type ReactElement } from "react";
import { useTelemetry } from "./hooks/useTelemetry";
import { useRobotControls } from "./hooks/useRobotControls";
import { usePanelVisibility } from "./hooks/usePanelVisibility";
import { usePaint } from "./hooks/usePaint";
import { visibleSidePanels, type SidePanelKey } from "./layout/panels";
import { PanelLayout } from "./components/PanelLayout";
import { ViewerPanel } from "./components/ViewerPanel";
import { StatusBar } from "./components/StatusBar";
import { JointTable } from "./components/JointTable";
import { JointTrendPanel } from "./components/JointTrendPanel";
import { ImuPanel } from "./components/ImuPanel";
import { BatteryGauge } from "./components/BatteryGauge";
import { ControlPanel } from "./components/ControlPanel";
import { PoseEditorPanel } from "./components/PoseEditorPanel";
import { Loading } from "./components/Loading";
import { Help } from "./components/Help";
import { PanelVisibilityPicker } from "./components/PanelVisibilityPicker";
import { ColorPanel } from "./components/ColorPanel";
import { SimulationPanel } from "./components/SimulationPanel";

export default function App() {
  const { tele, jointHistory } = useTelemetry();
  const paint = usePaint();
  const controls = useRobotControls(tele, paint.paintMode);
  const visibility = usePanelVisibility();
  const { panels } = visibility;
  const {
    availability,
    canPlayMotion,
    velocity,
    pose,
    effectiveTele,
    handleBackendChange,
    handleSimulationPause,
    handleSimulationReset,
    handleMotion,
    handleEstop,
    handlePoseEnabled,
    handlePoseOverride,
    handleClearPose,
  } = controls;
  const { physics, estopOn, controller, canDrive, canEditPose } = availability;

  // Each side panel must have a renderer. Position and order belong to the registry.
  const render = {
    battery: () =>
      effectiveTele && (
        <BatteryGauge battery={effectiveTele.battery} system={effectiveTele.system} />
      ),
    imu: () => effectiveTele && <ImuPanel imu={effectiveTele.imu} feet={effectiveTele.feet} />,
    jointTrends: () =>
      effectiveTele && <JointTrendPanel joints={effectiveTele.joints} history={jointHistory} />,
    jointTable: () => effectiveTele && <JointTable joints={effectiveTele.joints} />,
    operator: () => (
      <ControlPanel
        estopOn={estopOn}
        activeMotion={effectiveTele?.motion ?? null}
        vel={velocity.vel}
        onMove={velocity.onMove}
        onTurn={velocity.onTurn}
        onEstop={handleEstop}
        onMotion={handleMotion}
        physics={physics}
        driveDisabled={!canDrive}
        motionsDisabled={!canPlayMotion}
        motionPlaying={physics && controller === "motion"}
        inputEpoch={velocity.inputEpoch}
      />
    ),
    poseEditor: () =>
      effectiveTele && (
        <PoseEditorPanel
          joints={effectiveTele.joints}
          enabled={pose.enabled}
          onEnabledChange={handlePoseEnabled}
          overrides={pose.overrides}
          onSetOverride={handlePoseOverride}
          onClearOverrides={handleClearPose}
          disabled={!canEditPose}
          physics={physics}
        />
      ),
    color: () => (
      <ColorPanel
        linkNames={paint.linkNames}
        linkDefaults={paint.linkDefaults}
        selectedLink={paint.selectedLink}
        onSelectLink={paint.selectLink}
        colorOverrides={paint.overrides}
        onSetColor={paint.setColor}
        onResetLink={paint.resetLink}
        onResetAll={paint.resetAll}
        onSetAllColor={paint.fill}
      />
    ),
    help: () => <Help />,
  } satisfies Record<SidePanelKey, () => ReactElement | null>;

  function side(area: "left" | "right") {
    const keys = visibleSidePanels(panels, area);
    if (!keys.length) return null;
    if (area === "left" && !effectiveTele) return <Loading />;
    return (
      <>
        {keys.map((key) => (
          <Fragment key={key}>{render[key]()}</Fragment>
        ))}
      </>
    );
  }

  return (
    <div className="app-shell flex flex-col">
      <div className="shrink-0">
        <StatusBar mode={effectiveTele?.mode} battery={effectiveTele?.battery}>
          <PanelVisibilityPicker {...visibility} />
        </StatusBar>

        <SimulationPanel
          availability={availability}
          motion={tele?.motion}
          onBackendChange={handleBackendChange}
          onPause={handleSimulationPause}
          onReset={handleSimulationReset}
        />
      </div>

      <PanelLayout
        left={side("left")}
        viewer={panels.viewer ? <ViewerPanel controls={controls} paint={paint} /> : null}
        right={side("right")}
        painting={paint.paintMode}
        operator={panels.operator}
      />
    </div>
  );
}
