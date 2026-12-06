// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import URDFLoader, { URDFRobot } from "urdf-loader";
import type { JointState, Imu, Odom } from "../../types";
import { D2R, EXPLODE_SCALE, PACKAGE_BASE, RENDER_ORDER_HELPER, URDF_URL } from "./config";
import type { AxesState, InspectMode, MeshInfo } from "./types";
import { applyMaterialMode } from "./applyMaterialMode";
import { applyColorOverrides } from "./applyColorOverrides";
import { captureNewMeshes } from "./meshCapture";
import { FootprintTrail } from "./footprints";
import { applyPhysicsPose, type PhysicsPose } from "./physicsPose";
import { lookAnglesInRobotFrame } from "./lookTarget";
import { CameraFollow } from "./cameraFollow";
import { applyCameraPreset } from "./cameraPreset";
import { VisualFrameTracker } from "./visualFrame";
import { createSceneDisposer } from "./sceneDisposal";
import { alignUrdfToFloor, isFootVisualMesh, liftAnimationFeetAboveFloor } from "./floorAlignment";
import { AxesPanel } from "./AxesPanel";
import { InspectPanel } from "./InspectPanel";
import { ViewControls } from "./ViewControls";
import { Loading } from "../Loading";
import { PaintTapTracker } from "./paintGesture";
import { pickPaintHit } from "./paintPicking";

interface Props {
  joints: JointState[];
  imu: Imu | undefined;
  /** Walked-to body pose — moves the whole robot across the grid. */
  odom?: Odom | null;
  /** Foot-contact flags; rising edges stamp footprints while driving. */
  feet?: [boolean, boolean] | null;
  /** Full physical floating-base pose, in MuJoCo's Z-up world frame. */
  basePose?: PhysicsPose | null;
  /** Lightweight gait's body pose, in the same frame; inspection can override it. */
  animationPose?: PhysicsPose | null;
  /** Actual left/right contact positions in that same world frame. */
  footPositions?: [[number, number, number], [number, number, number]] | null;
  /** A backwards jump identifies a simulation reset and clears its foot trail. */
  simulationTime?: number;
  colorOverrides?: Record<string, string>;
  onLinkNames?: (names: string[]) => void;
  onLinkDefaults?: (defaults: Record<string, string>) => void;
  paintMode?: boolean;
  selectedLink?: string | null;
  onSelectLink?: (name: string | null) => void;
  onHoverLink?: (name: string | null) => void;
  /** Gaze-follow: while true, pointer moves report a head look target. */
  lookMode?: boolean;
  onLook?: (target: { yaw_deg: number; pitch_deg: number }) => void;
}

interface ViewApi {
  rotate: (azimuthDeg: number, elevationDeg: number) => void;
  zoom: (factor: number) => void;
  reset: () => void;
  view: (preset: "front" | "side" | "top" | "iso") => void;
}

interface HeadRig {
  link: THREE.Object3D;
  restQuat: THREE.Quaternion;
}

export function DuckViewer({
  joints,
  imu,
  odom,
  feet,
  basePose,
  animationPose,
  footPositions,
  simulationTime,
  colorOverrides,
  onLinkNames,
  onLinkDefaults,
  paintMode = false,
  selectedLink = null,
  onSelectLink,
  onHoverLink,
  lookMode = false,
  onLook,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const robotRef = useRef<URDFRobot | null>(null);
  const headRigRef = useRef<HeadRig | null>(null);
  const useSyntheticHeadRigRef = useRef(false);
  const tiltGroupRef = useRef<THREE.Group | null>(null);
  const latestRef = useRef<Props>({
    joints,
    imu,
    odom,
    feet,
    basePose,
    animationPose,
    footPositions,
    simulationTime,
  });
  const apiRef = useRef<ViewApi | null>(null);
  const worldAxesRef = useRef<THREE.Object3D | null>(null);
  const bodyAxesRef = useRef<THREE.Object3D | null>(null);
  const jointAxisArrowsRef = useRef<THREE.Object3D[]>([]);
  const meshInfosRef = useRef<MeshInfo[]>([]);
  const explodeRef = useRef(0);
  const lockPoseRef = useRef(true);
  const animateRef = useRef(false);
  const animateStartRef = useRef(0);
  const viewModeRef = useRef<InspectMode>("solid");
  const colorOverridesRef = useRef<Record<string, string>>({});
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "unavailable">("loading");
  const [renderAttempt, setRenderAttempt] = useState(0);
  const invalidateRef = useRef<() => void>(() => {});
  const [axes, setAxes] = useState<AxesState>({ world: false, body: false, joint: false });
  const [explode, setExplode] = useState(0);
  const [viewMode, setViewMode] = useState<InspectMode>("solid");
  const [lockPose, setLockPose] = useState(true);
  const [animate, setAnimate] = useState(false);
  const knownLinkNamesRef = useRef<string[]>([]);
  const onLinkNamesRef = useRef(onLinkNames);
  const onLinkDefaultsRef = useRef(onLinkDefaults);
  const paintModeRef = useRef(paintMode);
  const selectedLinkRef = useRef<string | null>(selectedLink);
  const hoverLinkRef = useRef<string | null>(null);
  const onSelectLinkRef = useRef(onSelectLink);
  const onHoverLinkRef = useRef(onHoverLink);
  const lookModeRef = useRef(lookMode);
  const onLookRef = useRef(onLook);
  const outlinesByLinkRef = useRef<Map<string, THREE.LineSegments[]>>(new Map());
  const refreshOutlinesRef = useRef<() => void>(() => {});
  const rendererDomRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    onLinkNamesRef.current = onLinkNames;
  }, [onLinkNames]);
  useEffect(() => {
    onLinkDefaultsRef.current = onLinkDefaults;
  }, [onLinkDefaults]);
  useEffect(() => {
    onSelectLinkRef.current = onSelectLink;
  }, [onSelectLink]);
  useEffect(() => {
    onHoverLinkRef.current = onHoverLink;
  }, [onHoverLink]);
  useEffect(() => {
    lookModeRef.current = lookMode;
  }, [lookMode]);
  useEffect(() => {
    onLookRef.current = onLook;
  }, [onLook]);

  useEffect(() => {
    latestRef.current = {
      joints,
      imu,
      odom,
      feet,
      basePose,
      animationPose,
      footPositions,
      simulationTime,
    };
  }, [joints, imu, odom, feet, basePose, animationPose, footPositions, simulationTime]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    setStatus("loading");
    // URDF/STL loads can't be aborted. If this effect is torn down first
    // (StrictMode double-mount, viewer panel toggled quickly) their
    // callbacks must not write into the refs the next mount owns.
    let disposed = false;
    let assetFailed = false;
    let loadedRobot: URDFRobot | null = null;
    let meshesDirty = false;
    let pendingMeshes = 0;
    const disposeScene = createSceneDisposer();
    const cameraFollow = new CameraFollow();
    let userHasInteracted = false;
    let invalidated = true;
    const invalidate = () => {
      invalidated = true;
    };
    invalidateRef.current = invalidate;
    const frameTracker = new VisualFrameTracker();

    // ---- scene / camera / renderer ----
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);

    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    camera.position.set(1, 0.7, 1);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch (error) {
      console.warn("3D viewer could not start", error);
      setStatus("unavailable");
      invalidateRef.current = () => {};
      return;
    }
    // High-density mobile screens otherwise multiply this CAD scene's pixel
    // work by nine or more, with little visible benefit at this panel size.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.outline = "none";
    rendererDomRef.current = renderer.domElement;
    let contextLost = false;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      setStatus("unavailable");
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);

    // Damping OFF: programmatic camera moves apply instantly without
    // OrbitControls smoothing the change away.
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.addEventListener("change", invalidate);
    controls.target.set(0, 0.1, 0);
    controls.update();

    // ---- lights / grid ----
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const sun = new THREE.DirectionalLight(0xffffff, 1.0);
    sun.position.set(3, 6, 4);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xfde68a, 0.25);
    fill.position.set(-3, 2, -2);
    scene.add(fill);
    // Animation fits inside this 4 m arena. Physics can walk indefinitely;
    // move the grid in whole metres so its 0.1 m lines stay world-aligned.
    const grid = new THREE.GridHelper(4, 40, 0x334155, 0x1e293b);
    scene.add(grid);

    // odomGroup carries the walked-to position/heading; tiltGroup gets IMU;
    // zUp converts URDF Z-up into our Y-up scene.
    const odomGroup = new THREE.Group();
    const tiltGroup = new THREE.Group();
    const zUp = new THREE.Group();
    zUp.rotation.x = -Math.PI / 2;
    tiltGroup.add(zUp);
    odomGroup.add(tiltGroup);
    scene.add(odomGroup);
    tiltGroupRef.current = tiltGroup;

    // Footprint decals live in world space so they stay put as the duck walks.
    const footTrail = new FootprintTrail(scene);
    const footVisuals: THREE.Mesh[] = [];

    // World axes anchor outside tiltGroup so they stay aligned with the grid
    // even when the IMU pitches/rolls the robot frame.
    const worldZUp = new THREE.Group();
    worldZUp.rotation.x = -Math.PI / 2;
    const worldAxes = new THREE.AxesHelper(0.25);
    (worldAxes.material as THREE.Material).depthTest = false;
    worldAxes.renderOrder = RENDER_ORDER_HELPER;
    worldAxes.visible = false;
    worldZUp.add(worldAxes);
    scene.add(worldZUp);
    worldAxesRef.current = worldAxes;

    // ---- imperative view API (used by keyboard + buttons + initial fit) ----
    const api: ViewApi = {
      rotate(azimDeg, elevDeg) {
        userHasInteracted = true;
        const offset = camera.position.clone().sub(controls.target);
        const sph = new THREE.Spherical().setFromVector3(offset);
        sph.theta -= azimDeg * D2R;
        sph.phi -= elevDeg * D2R;
        sph.phi = Math.max(0.05, Math.min(Math.PI - 0.05, sph.phi));
        offset.setFromSpherical(sph);
        camera.position.copy(controls.target).add(offset);
        controls.update();
      },
      zoom(factor) {
        userHasInteracted = true;
        const offset = camera.position.clone().sub(controls.target);
        offset.multiplyScalar(factor);
        camera.position.copy(controls.target).add(offset);
        controls.update();
      },
      reset() {
        userHasInteracted = true;
        controls.reset();
      },
      view(preset) {
        userHasInteracted = true;
        applyCameraPreset(camera.position, controls.target, preset);
        controls.update();
      },
    };
    apiRef.current = api;

    // ---- URDF loading ----
    // Mobile browsers settle the layout (address bar collapse, safe-area
    // insets, orientation flip) AFTER the URDF has loaded, so a one-shot
    // fit on load can run against a stale canvas size and end up
    // zoomed-in. Keep re-fitting on every layout change UNTIL the user
    // grabs the camera; once they orbit / zoom, lock in their view.
    let droppedToFloor = false;
    controls.addEventListener("start", () => {
      userHasInteracted = true;
    });

    const fitToRobot = () => {
      if (assetFailed || contextLost || pendingMeshes > 0) return;
      const robot = robotRef.current;
      if (!robot) return;

      const robotBox = new THREE.Box3().setFromObject(robot);
      if (!isFinite(robotBox.min.z) || robotBox.isEmpty()) return; // try again later

      // Wait for a non-zero canvas. On mobile the mount can briefly be
      // 0×0 while React/Vite are settling layout — fitting against that
      // produces NaN aspect / zero distance.
      const cw = mount.clientWidth;
      const ch = mount.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      // One-shot floor drop — only the first successful fit moves the
      // robot; subsequent re-fits just retarget the camera.
      const explicitPose =
        latestRef.current.basePose ||
        (explodeRef.current === 0 && !animateRef.current && latestRef.current.animationPose);
      if (!droppedToFloor && !explicitPose) {
        alignUrdfToFloor(robot, robotBox);
        droppedToFloor = true;
      }

      // Loading callbacks still finish floor/readiness work after a user has
      // chosen a view, but must not replace that camera choice on completion.
      if (!userHasInteracted) {
        const worldBox = new THREE.Box3().setFromObject(tiltGroup);
        const size = worldBox.getSize(new THREE.Vector3());
        const center = worldBox.getCenter(new THREE.Vector3());
        // Fit both axes with padding so narrow viewports do not crop the robot.
        const radius = Math.max(size.x, size.y, size.z, 0.05);
        const vFov = (camera.fov * Math.PI) / 180;
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
        const fitFov = Math.min(vFov, hFov);
        const FRAMING = 1.2;
        const distance = (radius / Math.sin(fitFov / 2)) * FRAMING;

        const dir = new THREE.Vector3(0.7, 0.4, 0.7).normalize();
        controls.target.copy(center);
        camera.position.copy(center).addScaledVector(dir, distance);
        camera.near = Math.max(0.001, distance / 200);
        camera.far = distance * 200;
        camera.updateProjectionMatrix();
        controls.update();
        controls.saveState(); // .reset() returns to the most recent fit
        cameraFollow.rebase(odomGroup.position.x, odomGroup.position.z);
      }

      setStatus((prev) => (prev === "ready" ? prev : "ready"));
    };

    const manager = new THREE.LoadingManager();
    const onAssetError = () => {
      if (disposed) return;
      assetFailed = true;
      if (!contextLost) setStatus("missing");
    };
    manager.onError = onAssetError;
    // onLoad set BEFORE loader.load so we never miss the completion event
    // (set-after-the-fact is a known footgun with LoadingManager).
    manager.onLoad = () => {
      if (disposed) {
        if (loadedRobot) disposeScene(loadedRobot);
      } else {
        meshesDirty = true;
        fitToRobot();
      }
    };

    const loader = new URDFLoader(manager);
    loader.packages = PACKAGE_BASE;
    // FileLoader deduplicates simultaneous requests (including StrictMode's
    // mounts), but reports manager events only to the first request's manager.
    // Observe this loader's completion callback so every consumer captures,
    // reports errors, and disposes its own meshes even when requests are shared.
    loader.loadMeshCb = (url, meshManager, done) => {
      pendingMeshes++;
      loader.defaultMeshLoader(url, meshManager, (object, error) => {
        done(object, error);
        pendingMeshes--;
        if (disposed) {
          if (object) disposeScene(object);
          return;
        }
        if (error) onAssetError();
        meshesDirty = true;
        if (pendingMeshes === 0 && loadedRobot) fitToRobot();
      });
    };
    loader.load(
      URDF_URL,
      (robot) => {
        loadedRobot = robot;
        if (disposed) return;
        meshesDirty = true;
        zUp.add(robot);
        robotRef.current = robot;
        const initialPose =
          latestRef.current.basePose ||
          (explodeRef.current === 0 && !animateRef.current && latestRef.current.animationPose);
        if (initialPose) {
          applyPhysicsPose(odomGroup, initialPose);
          tiltGroup.quaternion.identity();
        }

        // Body axes (toggled by AxesPanel).
        const bodyAxes = new THREE.AxesHelper(0.12);
        (bodyAxes.material as THREE.Material).depthTest = false;
        bodyAxes.renderOrder = RENDER_ORDER_HELPER;
        bodyAxes.visible = false;
        robot.add(bodyAxes);
        bodyAxesRef.current = bodyAxes;

        // Per-joint axis arrows. Rotation around an axis leaves the axis
        // invariant, so parenting the arrow to the joint (rather than its
        // parent link) is fine — the visible direction does not change as the
        // joint rotates.
        const jointArrows: THREE.Object3D[] = [];
        for (const name of Object.keys(robot.joints)) {
          const joint = robot.joints[name];
          const type = (joint as { jointType?: string }).jointType;
          if (type !== "revolute" && type !== "continuous") continue;
          const axis = (joint as { axis?: THREE.Vector3 }).axis;
          if (!axis) continue;
          const arrow = new THREE.ArrowHelper(
            axis.clone().normalize(),
            new THREE.Vector3(),
            0.05,
            0xfbbf24,
            0.018,
            0.014,
          );
          (arrow.line.material as THREE.Material).depthTest = false;
          (arrow.cone.material as THREE.Material).depthTest = false;
          arrow.renderOrder = RENDER_ORDER_HELPER;
          arrow.visible = false;
          joint.add(arrow);
          jointArrows.push(arrow);
        }
        jointAxisArrowsRef.current = jointArrows;

        // Synthetic head rig — composes the 4 MJCF head joints when the URDF
        // doesn't expose them as revolute.
        const hasNativeHeadJoints =
          !!robot.joints?.neck_pitch &&
          !!robot.joints?.head_pitch &&
          !!robot.joints?.head_yaw &&
          !!robot.joints?.head_roll;
        useSyntheticHeadRigRef.current = !hasNativeHeadJoints;
        if (useSyntheticHeadRigRef.current) {
          const neckLink = robot.links?.["neck_pitch_assembly"];
          if (neckLink) {
            headRigRef.current = {
              link: neckLink,
              restQuat: neckLink.quaternion.clone(),
            };
          } else {
            console.warn("neck_pitch_assembly link not found; head will be static");
          }
        }
        fitToRobot();
      },
      undefined,
      (err) => {
        if (disposed) return;
        console.error("URDF load failed", err);
        if (!contextLost) setStatus("missing");
      },
    );

    // ---- keyboard shortcuts ----
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable
      )
        return;
      const step = e.shiftKey ? 15 : 5;
      switch (e.key) {
        case "ArrowLeft":
          api.rotate(-step, 0);
          e.preventDefault();
          break;
        case "ArrowRight":
          api.rotate(step, 0);
          e.preventDefault();
          break;
        case "ArrowUp":
          api.rotate(0, -step);
          e.preventDefault();
          break;
        case "ArrowDown":
          api.rotate(0, step);
          e.preventDefault();
          break;
        case "+":
        case "=":
          api.zoom(0.9);
          break;
        case "-":
        case "_":
          api.zoom(1.1);
          break;
        case "0":
        case "Home":
          api.reset();
          break;
        case "1":
          api.view("front");
          break;
        case "3":
          api.view("side");
          break;
        case "5":
          api.view("iso");
          break;
        case "7":
          api.view("top");
          break;
      }
    };
    window.addEventListener("keydown", onKey);

    // ---- paint mode: edge-outline highlight + click-to-pick + hover preview ----
    // Outlines render on top (depthTest=false) so they stay visible even
    // through occluding geometry. Each outline gets its own material clone
    // so we can drive selected vs hover with independent colour/opacity.
    // A bright preview identifies the next target before committing paint.
    const SELECTED_OPACITY = 0.5;
    const HOVER_OPACITY = 0.85;
    let reportedHover: string | null = null;

    const refreshOutlineVisibility = () => {
      invalidate();
      const sel = paintModeRef.current ? selectedLinkRef.current : null;
      const hov = paintModeRef.current ? hoverLinkRef.current : null;
      if (reportedHover !== hov) {
        reportedHover = hov;
        onHoverLinkRef.current?.(hov);
      }
      for (const [link, lines] of outlinesByLinkRef.current.entries()) {
        const isSel = link === sel;
        const isHov = link === hov;
        const visible = isSel || isHov;
        for (const l of lines) {
          l.visible = visible;
          if (visible) {
            const mat = l.material as THREE.LineBasicMaterial;
            mat.color.setHex(isHov ? 0x67e8f9 : 0xffffff);
            mat.opacity = isHov ? HOVER_OPACITY : SELECTED_OPACITY;
          }
        }
      }
    };
    refreshOutlinesRef.current = refreshOutlineVisibility;

    const setHoverLink = (link: string | null) => {
      if (hoverLinkRef.current === link) return;
      hoverLinkRef.current = link;
      refreshOutlineVisibility();
    };

    const ndc = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();
    const paintMeshes: THREE.Mesh[] = [];
    const paintLinks = new Map<THREE.Object3D, string>();
    const paintIntersections: THREE.Intersection[] = [];
    const pickLinkAt = (clientX: number, clientY: number, pointerType: string): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || paintMeshes.length === 0) return null;
      return (
        pickPaintHit((dx, dy) => {
          const px = clientX + dx - rect.left;
          const py = clientY + dy - rect.top;
          if (px < 0 || py < 0 || px > rect.width || py > rect.height) return null;
          ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
          raycaster.setFromCamera(ndc, camera);
          paintIntersections.length = 0;
          raycaster.intersectObjects(paintMeshes, false, paintIntersections);
          const hit = paintIntersections[0];
          const link = hit && paintLinks.get(hit.object);
          return link ? { link, distance: hit.distance } : null;
        }, pointerType)?.link ?? null
      );
    };

    const paintTap = new PaintTapTracker();
    let pressedLink: string | null = null;
    const onPointerDown = (e: PointerEvent) => {
      paintTap.begin(e, paintModeRef.current, performance.now());
      pendingMove = null;
      pressedLink = paintTap.isTapCandidate
        ? pickLinkAt(e.clientX, e.clientY, e.pointerType)
        : null;
      if (paintModeRef.current) setHoverLink(pressedLink);
    };
    const onPointerUp = (e: PointerEvent) => {
      const link = pressedLink;
      const tapped = paintTap.finish(e, performance.now());
      pressedLink = null;
      // Commit the previewed part even if the robot moved during the tap.
      // Missing a thin part must not clear the selection used by the palette.
      if (paintModeRef.current && tapped && link) onSelectLinkRef.current?.(link);
    };
    const onPointerCancel = (e: PointerEvent) => {
      paintTap.cancel(e.pointerId);
      pressedLink = null;
      pendingMove = null;
      setHoverLink(null);
    };

    // Gaze-follow: project the cursor onto the plane at head depth and
    // express the direction from the head to that point as yaw/pitch in the
    // robot's frame. The URDF is x-forward / z-up; after the zUp conversion
    // the robot faces scene +x and positive head yaw swings +x toward -z.
    // Working in world space keeps this correct from any camera angle.
    const headWorld = new THREE.Vector3();
    const lookVec = new THREE.Vector3();
    const computeLookTarget = (
      clientX: number,
      clientY: number,
    ): { yaw_deg: number; pitch_deg: number } | null => {
      const robot = robotRef.current;
      if (!robot) return null;
      const headObj = headRigRef.current?.link ?? robot.links?.["head"] ?? robot;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      headObj.getWorldPosition(headWorld);
      const dist = camera.position.distanceTo(headWorld);
      lookVec
        .copy(raycaster.ray.direction)
        .multiplyScalar(dist)
        .add(raycaster.ray.origin)
        .sub(headWorld);
      // Cursor hovering on the head itself → degenerate direction. Look at
      // the camera instead: pointing at the duck means "look at me".
      if (lookVec.length() < 0.08) lookVec.copy(camera.position).sub(headWorld);
      return lookAnglesInRobotFrame(lookVec, robot);
    };

    // Hover preview + gaze: re-evaluate on every pointermove (rAF-throttled)
    // so paint mode shows exactly which part will be picked and look mode
    // tracks the cursor without flooding the robot with commands.
    let pendingMove: { x: number; y: number; pointerType: string } | null = null;
    let moveRaf = 0;
    const flushHover = () => {
      moveRaf = 0;
      if (!pendingMove) return;
      const { x, y, pointerType } = pendingMove;
      pendingMove = null;
      if (paintModeRef.current) {
        setHoverLink(paintTap.isTapCandidate ? pressedLink : pickLinkAt(x, y, pointerType));
      }
      if (lookModeRef.current) {
        const target = computeLookTarget(x, y);
        if (target) onLookRef.current?.(target);
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      paintTap.move(e);
      if (!paintTap.isTapCandidate) pressedLink = null;
      if (!paintModeRef.current && !lookModeRef.current) return;
      pendingMove = { x: e.clientX, y: e.clientY, pointerType: e.pointerType };
      if (!moveRaf) moveRaf = requestAnimationFrame(flushHover);
    };
    const onPointerLeave = () => {
      pendingMove = null;
      setHoverLink(null);
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerCancel);
    renderer.domElement.addEventListener("lostpointercapture", onPointerCancel);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);

    // ---- resize ----
    const resize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (w <= 0 || h <= 0) return;
      // Match the canvas CSS size to its mount independently of device pixel ratio.
      renderer.setSize(w, h, true);
      invalidate();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // Complete readiness even if assets finished while the mount was zero
      // sized. fitToRobot preserves an explicitly chosen camera internally.
      fitToRobot();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // ---- render loop ----
    // Reused per-frame to keep tick allocation-free.
    const headEuler = new THREE.Euler(0, 0, 0, "ZYX");
    const headDelta = new THREE.Quaternion();
    const floorBox = new THREE.Box3();
    const explodeQ = new THREE.Quaternion();
    const explodeDir = new THREE.Vector3();
    // Follow-cam and footprint state are independent of joint articulation.
    let prevFeet: [boolean, boolean] = [true, true];
    let wasPhysics = false;
    let hadRootPose = false;
    let previousSimulationTime: number | undefined;
    let floorHandoffStartS: number | null = null;
    let floorHandoffHeight = 0;
    const FLOOR_HANDOFF_S = 0.15;
    const FOOT_LATERAL_M = 0.045;

    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (contextLost) return;
      const {
        joints: js,
        imu: im,
        odom: od,
        feet: ft,
        basePose: physicalPose,
        animationPose: gaitPose,
        footPositions: physicalFeet,
        simulationTime: simTime,
      } = latestRef.current;
      const robot = robotRef.current;
      const physics = !!physicalPose;
      const simulationReset =
        physics &&
        simTime !== undefined &&
        previousSimulationTime !== undefined &&
        simTime < previousSimulationTime;
      previousSimulationTime = physics ? simTime : undefined;
      const visualChanged = frameTracker.hasChanged(latestRef.current);
      // Keep the inexpensive frame check alive for incoming telemetry, but
      // skip articulation, CAD bounds work and GPU draws while nothing moves.
      // Fades and pose-to-floor blending must finish even after E-stop/Pause.
      if (
        !invalidated &&
        !visualChanged &&
        !meshesDirty &&
        !simulationReset &&
        !animateRef.current &&
        floorHandoffStartS === null &&
        !footTrail.hasVisiblePrints()
      )
        return;
      invalidated = false;
      if (simulationReset) {
        footTrail.clear();
        prevFeet = ft ?? [true, true];
      }
      if (physics !== wasPhysics) {
        footTrail.clear();
        prevFeet = ft ?? [true, true];
        if (!physics) grid.position.set(0, 0, 0);
        wasPhysics = physics;
      }

      // Resolve current explode factor (animated cycle overrides the slider).
      let factor = explodeRef.current;
      if (animateRef.current) {
        const dt = (performance.now() - animateStartRef.current) / 1000;
        factor = 0.5 - 0.5 * Math.cos((dt * Math.PI) / 2); // 4-second period
      }
      const inspecting = factor > 0 && lockPoseRef.current;
      const rootPose = physicalPose ?? (factor === 0 && !animateRef.current ? gaitPose : null);
      if (!!rootPose !== hadRootPose) {
        const previousHeight = odomGroup.position.y;
        odomGroup.quaternion.identity();
        tiltGroup.quaternion.identity();
        if (rootPose) {
          floorHandoffStartS = null;
          if (robot) robot.position.set(0, 0, 0);
        } else {
          // Restore floor alignment, preserving height during exploded inspection.
          odomGroup.position.y = 0;
          if (robot) robot.position.set(0, 0, previousHeight);
          floorHandoffHeight = previousHeight;
          floorHandoffStartS = inspecting ? null : performance.now() / 1000;
          droppedToFloor = true;
        }
        hadRootPose = !!rootPose;
      }

      // A loader completion callback follows each attachment. Capture only when
      // meshes arrive, avoiding a full CAD bounds traversal on every frame.
      if (robot && meshesDirty) {
        meshesDirty = false;
        const fresh = captureNewMeshes(robot, meshInfosRef.current);
        if (fresh.length > 0) {
          meshInfosRef.current = [...meshInfosRef.current, ...fresh];
          for (const info of fresh) {
            if (isFootVisualMesh(info.mesh, info.linkName)) footVisuals.push(info.mesh);
            paintMeshes.push(info.mesh);
            if (info.linkName) paintLinks.set(info.mesh, info.linkName);
          }
          applyMaterialMode(meshInfosRef.current, viewModeRef.current);
          applyColorOverrides(meshInfosRef.current, colorOverridesRef.current);
          // Build edge outlines for newly streamed meshes. They live as
          // children of the mesh so they ride along with joint motion and
          // explode offsets for free. Material is cloned per outline so
          // each one's opacity can be tweened independently between the
          // selected and hover states.
          for (const info of fresh) {
            if (!info.linkName) continue;
            const geom = info.mesh.geometry as THREE.BufferGeometry | undefined;
            if (!geom) continue;
            const edges = new THREE.EdgesGeometry(geom, 30);
            const mat = new THREE.LineBasicMaterial({
              color: 0xffffff,
              depthTest: false,
              transparent: true,
              opacity: HOVER_OPACITY,
            });
            const line = new THREE.LineSegments(edges, mat);
            line.renderOrder = RENDER_ORDER_HELPER + 1;
            line.visible = false;
            info.mesh.add(line);
            const arr = outlinesByLinkRef.current.get(info.linkName) ?? [];
            arr.push(line);
            outlinesByLinkRef.current.set(info.linkName, arr);
          }
          refreshOutlineVisibility();
          const names = Array.from(
            new Set(meshInfosRef.current.map((i) => i.linkName).filter((n): n is string => !!n)),
          ).sort();
          const prev = knownLinkNamesRef.current;
          if (prev.length !== names.length || !prev.every((n, i) => n === names[i])) {
            knownLinkNamesRef.current = names;
            onLinkNamesRef.current?.(names);
            const defaults: Record<string, string> = {};
            for (const info of meshInfosRef.current) {
              if (!info.linkName || defaults[info.linkName]) continue;
              const c = info.origMaterial.color;
              if (c) defaults[info.linkName] = "#" + c.getHexString();
            }
            onLinkDefaultsRef.current?.(defaults);
          }
        }
      }

      if (robot) {
        // Live physics and the fitted gait contain actual MuJoCo angles,
        // which can exceed its soft limits. Inspection only changes CAD joints;
        // it never changes the physical root or sends a command to the worker.
        for (const handle of Object.values(robot.joints)) handle.ignoreLimits = !!rootPose;
        if (physics) {
          // Default decorative joints before applying the current frame, so
          // older telemetry without antennas cannot retain an Animation pose.
          robot.joints.left_antenna?.setJointValue(0);
          robot.joints.right_antenna?.setJointValue(0);
        }
        if (inspecting) {
          // Freeze every revolute joint at its URDF rest pose for a clean,
          // symmetric explosion.
          for (const name of Object.keys(robot.joints)) {
            robot.joints[name].setJointValue(0);
          }
        } else {
          for (const j of js) {
            const handle = robot.joints[j.name];
            if (handle) handle.setJointValue(j.angle_deg * D2R);
          }
        }

        // Synthetic head rig.
        const rig = headRigRef.current;
        if (useSyntheticHeadRigRef.current && rig) {
          if (inspecting) {
            rig.link.quaternion.copy(rig.restQuat);
          } else {
            let np = 0,
              hp = 0,
              hy = 0,
              hr = 0;
            for (const j of js) {
              switch (j.name) {
                case "neck_pitch":
                  np = j.angle_deg;
                  break;
                case "head_pitch":
                  hp = j.angle_deg;
                  break;
                case "head_yaw":
                  hy = j.angle_deg;
                  break;
                case "head_roll":
                  hr = j.angle_deg;
                  break;
              }
            }
            headEuler.set(hr * D2R, (np + hp) * D2R, hy * D2R, "ZYX");
            headDelta.setFromEuler(headEuler);
            rig.link.quaternion.copy(rig.restQuat).multiply(headDelta);
          }
        }

        // Apply the radial explode offset. We rotate `outwardWorld` into the
        // parent's local frame *every* frame so the explosion stays radial
        // even when joints have moved between capture and now.
        if (meshInfosRef.current.length > 0) {
          const off = factor * EXPLODE_SCALE;
          for (const info of meshInfosRef.current) {
            info.mesh.position.copy(info.restPos);
            if (off !== 0 && info.mesh.parent) {
              info.mesh.parent.getWorldQuaternion(explodeQ);
              explodeQ.invert();
              explodeDir.copy(info.outwardWorld).applyQuaternion(explodeQ);
              info.mesh.position.addScaledVector(explodeDir, off);
            }
          }
        }

        if (rootPose) {
          robot.position.set(0, 0, 0);
        }
      }
      if (tiltGroupRef.current) {
        if (rootPose) {
          tiltGroupRef.current.quaternion.identity();
        } else if (inspecting || !im) {
          tiltGroupRef.current.rotation.x = 0;
          tiltGroupRef.current.rotation.z = 0;
        } else {
          tiltGroupRef.current.rotation.x = im.pitch_deg * D2R * 0.3;
          tiltGroupRef.current.rotation.z = im.roll_deg * D2R * 0.3;
        }
      }

      // ---- odometry: place the robot, pan the camera, stamp footprints ----
      const nowS = performance.now() / 1000;
      if (rootPose || od) {
        // URDF world (x fwd, y left, z up) → scene (x, −y horizontal, y up);
        // yaw about URDF z becomes rotation about scene y.
        const sceneX = rootPose ? rootPose.position[0] : od!.x_m;
        const sceneZ = rootPose ? -rootPose.position[1] : -od!.y_m;
        let yawRad: number;
        if (rootPose) {
          applyPhysicsPose(odomGroup, rootPose);
          if (physics) grid.position.set(Math.round(sceneX), 0, Math.round(sceneZ));
          const [w, x, y, z] = rootPose.quaternion;
          yawRad = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
        } else {
          yawRad = od!.yaw_deg * D2R;
          odomGroup.position.set(sceneX, 0, sceneZ);
          odomGroup.rotation.set(0, yawRad, 0);
        }

        const moved = cameraFollow.update(camera, controls, sceneX, sceneZ);

        // Stamp a print when a foot lands while the body is displacing.
        if (ft && (physics || moved)) {
          for (let i = 0; i < 2; i++) {
            if (!ft[i] || prevFeet[i]) continue;
            if (physics) {
              const contact = physicalFeet?.[i];
              if (contact) footTrail.drop(contact[0], -contact[1], yawRad, nowS);
              continue;
            }
            const side = i === 0 ? 1 : -1; // [left, right] → ± lateral offset
            const lx = -Math.sin(yawRad) * side * FOOT_LATERAL_M;
            const lz = -Math.cos(yawRad) * side * FOOT_LATERAL_M;
            footTrail.drop(sceneX + lx, sceneZ + lz, yawRad, nowS);
          }
        }
        if (ft) prevFeet = ft;
      }
      footTrail.update(nowS);

      // Measure after this frame's tilt and odometry are applied, including
      // the frame where a gait pose hands control back to legacy poses.
      // Simulation keeps its physical height. The lightweight gait needs only
      // enough visual clearance for the actual CAD feet, including its blends.
      if (robot && rootPose && !physics) {
        liftAnimationFeetAboveFloor(odomGroup, footVisuals);
      } else if (robot && !rootPose && droppedToFloor && !inspecting) {
        const progress =
          floorHandoffStartS === null ? 1 : (nowS - floorHandoffStartS) / FLOOR_HANDOFF_S;
        alignUrdfToFloor(
          robot,
          floorBox,
          floorHandoffStartS === null ? undefined : { height: floorHandoffHeight, progress },
        );
        if (progress >= 1) floorHandoffStartS = null;
      }

      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      if (moveRaf) cancelAnimationFrame(moveRaf);
      window.removeEventListener("keydown", onKey);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerCancel);
      renderer.domElement.removeEventListener("lostpointercapture", onPointerCancel);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      ro.disconnect();
      footTrail.dispose();
      controls.removeEventListener("change", invalidate);
      controls.dispose();
      // Free GPU buffers for everything in the scene: STL meshes and their
      // cloned materials, paint-mode edge outlines, helpers, grid.
      disposeScene(scene);
      renderer.dispose();
      // Release the WebGL context immediately to avoid exhausting the browser's limit.
      renderer.forceContextLoss();
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }
      apiRef.current = null;
      robotRef.current = null;
      tiltGroupRef.current = null;
      knownLinkNamesRef.current = [];
      headRigRef.current = null;
      worldAxesRef.current = null;
      bodyAxesRef.current = null;
      jointAxisArrowsRef.current = [];
      meshInfosRef.current = [];
      paintMeshes.length = 0;
      paintLinks.clear();
      paintIntersections.length = 0;
      hoverLinkRef.current = null;
      if (reportedHover !== null) onHoverLinkRef.current?.(null);
      outlinesByLinkRef.current.clear();
      rendererDomRef.current = null;
      refreshOutlinesRef.current = () => {};
      invalidateRef.current = () => {};
    };
  }, [renderAttempt]);

  // ---- ref-syncing effects ----
  useEffect(() => {
    if (worldAxesRef.current) worldAxesRef.current.visible = axes.world;
    if (bodyAxesRef.current) bodyAxesRef.current.visible = axes.body;
    for (const a of jointAxisArrowsRef.current) a.visible = axes.joint;
    invalidateRef.current();
  }, [axes, status]);

  useEffect(() => {
    explodeRef.current = explode;
    invalidateRef.current();
  }, [explode]);
  useEffect(() => {
    lockPoseRef.current = lockPose;
    invalidateRef.current();
  }, [lockPose]);
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);
  useEffect(() => {
    if (animate && !animateRef.current) animateStartRef.current = performance.now();
    animateRef.current = animate;
    invalidateRef.current();
  }, [animate]);
  useEffect(() => {
    applyMaterialMode(meshInfosRef.current, viewMode);
    applyColorOverrides(meshInfosRef.current, colorOverridesRef.current);
    invalidateRef.current();
  }, [viewMode, status]);
  useEffect(() => {
    const next = colorOverrides ?? {};
    colorOverridesRef.current = next;
    applyColorOverrides(meshInfosRef.current, next);
    invalidateRef.current();
  }, [colorOverrides]);

  useEffect(() => {
    paintModeRef.current = paintMode;
    selectedLinkRef.current = selectedLink;
    if (!paintMode) hoverLinkRef.current = null;
    refreshOutlinesRef.current();
    const dom = rendererDomRef.current;
    if (dom) dom.style.cursor = paintMode ? "crosshair" : "";
  }, [paintMode, selectedLink, status]);

  // ---- on-screen camera buttons ----
  const call = useCallback(
    <K extends keyof ViewApi>(method: K, ...args: Parameters<ViewApi[K]>) => {
      const api = apiRef.current;
      if (!api) return;
      (api[method] as (...a: Parameters<ViewApi[K]>) => void)(...args);
    },
    [],
  );

  return (
    <div className="relative w-full h-full min-h-0">
      <div ref={mountRef} className="w-full h-full" />

      <ViewControls
        onRotate={(a, e) => call("rotate", a, e)}
        onZoom={(f) => call("zoom", f)}
        onReset={() => call("reset")}
        onPreset={(p) => call("view", p)}
      />

      <AxesPanel axes={axes} setAxes={setAxes} />

      <InspectPanel
        viewMode={viewMode}
        setViewMode={setViewMode}
        explode={explode}
        setExplode={setExplode}
        lockPose={lockPose}
        setLockPose={setLockPose}
        animate={animate}
        setAnimate={setAnimate}
        physicsMode={!!basePose}
      />

      {status === "unavailable" && (
        <div
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-slate-900/95 p-4 text-center"
          role="status"
        >
          <div className="font-semibold text-slate-200">3D view unavailable</div>
          <p className="max-w-sm text-sm text-slate-400">
            Your browser could not start or maintain the 3D view. The other controls are still
            available.
          </p>
          <button
            className="rounded bg-slate-700 px-4 py-2 text-sm text-white hover:bg-slate-600"
            onClick={() => setRenderAttempt((attempt) => attempt + 1)}
          >
            Retry 3D
          </button>
        </div>
      )}
      {(status === "loading" || status === "missing") && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 text-center p-4 pointer-events-none">
          {status === "loading" ? (
            <Loading label="Loading robot…" detail="Preparing the 3D view." />
          ) : (
            <div role="alert" className="text-rose-300 max-w-sm text-sm">
              <div className="font-semibold mb-1">Could not load the robot</div>
              <div className="text-slate-400">Check your connection and reload the page.</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
