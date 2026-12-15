import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Location, Lot } from "../types/domain";
import { construirRack3D, numeroUbicacion3D, RACKS_3D, type Rack3DModel } from "../lib/layout3d";

interface TipoColor {
  color: string;
  texto_claro: boolean;
}

interface Warehouse3DProps {
  locs: Location[];
  lots: Lot[];
  tipoById: Record<string, TipoColor>;
  dark?: boolean;
  paused?: boolean;
  selectedLocationId?: string;
  onSelectLocation?: (location: Location) => void;
}

const POSICION_X: Record<string, number> = {
  R1: 10.4,
  R2: 6.45,
  R3: 4.35,
  R4: 2.15,
  R5: -2.15,
  R6: -4.35,
  R7: -8.3,
};

const ANCHO_CELDA = 1.2;
const ALTO_CELDA = 0.76;
const FONDO_CELDA = 0.68;
const PASO_VERTICAL = 0.93;
const PASO_COLUMNA = 0.82;
const SEPARACION_PAR = 0.2;
const BASE_Y = 0.28;
const SUR_Z = -2.15;

function nombreRack(codigo: string): string {
  const numero = codigo.match(/\d+/)?.[0];
  return numero ? `Rack ${numero}` : codigo;
}

function etiquetaUbicacion(location: Location): string {
  return `${nombreRack(location.zona || "")} · Pos ${numeroUbicacion3D(location)}`;
}

function zColumna(columna: number): number {
  return SUR_Z + FONDO_CELDA / 2
    + columna * PASO_COLUMNA
    + Math.floor(columna / 2) * SEPARACION_PAR;
}

function yFila(fila: number, filas: number): number {
  return BASE_Y + ALTO_CELDA / 2 + (filas - 1 - fila) * PASO_VERTICAL;
}

function extremosRack(columnas: number): { sur: number; norte: number; centro: number; longitud: number } {
  const sur = zColumna(0) - FONDO_CELDA / 2 - 0.08;
  const norte = zColumna(columnas - 1) + FONDO_CELDA / 2 + 0.08;
  return { sur, norte, centro: (sur + norte) / 2, longitud: norte - sur };
}

function crearEtiqueta(texto: string, opciones: {
  fondo: string;
  color: string;
  borde?: string;
  escalaX: number;
  escalaY: number;
  fuente?: number;
}): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D no disponible");

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = opciones.fondo;
  ctx.fillRect(8, 8, canvas.width - 16, canvas.height - 16);
  ctx.lineWidth = 10;
  ctx.strokeStyle = opciones.borde ?? opciones.fondo;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  ctx.fillStyle = opciones.color;
  ctx.font = `800 ${opciones.fuente ?? 74}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(texto, canvas.width / 2, canvas.height / 2 + 2, canvas.width - 42);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(opciones.escalaX, opciones.escalaY, 1);
  sprite.renderOrder = 4;
  return sprite;
}

function crearPlacaNumero(numero: number, opciones: {
  face: 1 | -1;
  selected: boolean;
  dark: boolean;
}): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D no disponible");

  const background = opciones.selected ? "#e47b12" : opciones.dark ? "#14233d" : "#ffffff";
  const foreground = opciones.selected || opciones.dark ? "#ffffff" : "#0d2249";
  const border = opciones.selected ? "#ffd28e" : "#d8670b";
  ctx.fillStyle = border;
  ctx.fillRect(4, 4, 248, 184);
  ctx.fillStyle = background;
  ctx.fillRect(14, 14, 228, 164);
  ctx.fillStyle = foreground;
  ctx.font = `900 ${numero >= 100 ? 102 : 118}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(numero), 128, 100, 208);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.5), material);
  plate.position.set(opciones.face * (ANCHO_CELDA / 2 + 0.012), 0, 0);
  plate.rotation.y = opciones.face * Math.PI / 2;
  plate.renderOrder = 4;
  return plate;
}

function materialCelda(color: THREE.Color, selected: boolean): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.58,
    metalness: 0.08,
    transparent: true,
    opacity: 0.96,
    emissive: selected ? new THREE.Color("#e47b12") : new THREE.Color("#000000"),
    emissiveIntensity: selected ? 0.42 : 0,
  });
}

function colorSeguro(valor: string | undefined, fallback: string): THREE.Color {
  try {
    return new THREE.Color(valor || fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

export function Warehouse3D({
  locs, lots, tipoById, dark, paused = false, selectedLocationId, onSelectLocation,
}: Warehouse3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const resetCameraRef = useRef<(() => void) | null>(null);
  const pausedRef = useRef(paused);
  const selectRef = useRef(onSelectLocation);
  const selectedIdRef = useRef(selectedLocationId);
  const meshesByLocationRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const [hoveredLabel, setHoveredLabel] = useState("");
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => { selectRef.current = onSelectLocation; }, [onSelectLocation]);
  useEffect(() => {
    selectedIdRef.current = selectedLocationId;
    for (const [locationId, mesh] of meshesByLocationRef.current) {
      const selected = locationId === selectedLocationId;
      mesh.userData.selected = selected;
      if (mesh.material instanceof THREE.MeshStandardMaterial) {
        mesh.material.emissive.set(selected ? 0xe47b12 : 0x000000);
        mesh.material.emissiveIntensity = selected ? 0.42 : 0;
      }
    }
  }, [selectedLocationId]);

  const lotsByLoc = useMemo(() => {
    const by = new Map<string, Lot[]>();
    for (const lot of lots) {
      if (!lot.ubicacion) continue;
      const current = by.get(lot.ubicacion) ?? [];
      current.push(lot);
      by.set(lot.ubicacion, current);
    }
    return by;
  }, [lots]);

  const racks = useMemo(
    () => RACKS_3D.map(spec => construirRack3D(spec, locs)),
    [locs],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch {
      const errorFrame = window.requestAnimationFrame(() => {
        setWebglError("Este navegador no pudo iniciar WebGL para la vista 3D.");
      });
      return () => window.cancelAnimationFrame(errorFrame);
    }

    const interactive = !!selectRef.current;
    const background = dark ? new THREE.Color("#07101e") : new THREE.Color("#e9eef5");
    const scene = new THREE.Scene();
    scene.background = background;
    scene.fog = new THREE.Fog(background, 21, 43);

    const camera = new THREE.PerspectiveCamera(interactive ? 50 : 57, 1, 0.1, 90);
    const target = new THREE.Vector3(-1, 1.75, 1.45);
    const initialPosition = interactive
      ? new THREE.Vector3(-1, 7.3, -16.1)
      : new THREE.Vector3(-1, 7.9, -18.2);
    camera.position.copy(initialPosition);
    camera.lookAt(target);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.className = "block h-full w-full";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.setAttribute("aria-label", interactive
      ? "Entorno 3D interactivo del almacén. Arrastra para rotar, usa la rueda para acercar y pulsa un espacio para editarlo."
      : "Recorrido 3D animado del almacén.");
    renderer.domElement.tabIndex = 0;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enabled = interactive;
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.target.copy(target);
    controls.minDistance = 7;
    controls.maxDistance = 38;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.maxTargetRadius = 15;
    controls.screenSpacePanning = false;
    controls.update();

    const resetCamera = () => {
      camera.position.copy(initialPosition);
      controls.target.copy(target);
      controls.update();
    };
    resetCameraRef.current = resetCamera;

    scene.add(new THREE.HemisphereLight(dark ? 0xa8c7ff : 0xffffff, dark ? 0x07101e : 0x77859b, dark ? 1.7 : 2.35));
    const keyLight = new THREE.DirectionalLight(0xffffff, dark ? 2.1 : 2.55);
    keyLight.position.set(-4, 13, -8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -17;
    keyLight.shadow.camera.right = 17;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -9;
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xf8a647, 1.05);
    fillLight.position.set(9, 6, 6);
    scene.add(fillLight);

    const floorMaterial = new THREE.MeshStandardMaterial({
      color: dark ? 0x0c192b : 0xdde5ef,
      roughness: 0.93,
      metalness: 0,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(29, 18), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(-0.8, 0, 1.55);
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(29, 38, dark ? 0x344a68 : 0x9aa9bc, dark ? 0x1c304b : 0xc5ceda);
    grid.position.set(-0.8, 0.012, 1.55);
    grid.material.transparent = true;
    grid.material.opacity = dark ? 0.32 : 0.46;
    scene.add(grid);

    const northWall = new THREE.Mesh(
      new THREE.PlaneGeometry(29, 7),
      new THREE.MeshStandardMaterial({ color: dark ? 0x10213a : 0xf7f9fc, transparent: true, opacity: dark ? 0.34 : 0.62, roughness: 1 }),
    );
    northWall.position.set(-0.8, 3.5, 7.1);
    northWall.rotation.y = Math.PI;
    northWall.receiveShadow = true;
    scene.add(northWall);

    const aisle = new THREE.Mesh(
      new THREE.PlaneGeometry(2.95, 10.7),
      new THREE.MeshStandardMaterial({ color: 0xe47b12, transparent: true, opacity: dark ? 0.1 : 0.085, roughness: 1 }),
    );
    aisle.rotation.x = -Math.PI / 2;
    aisle.position.set(0, 0.018, 1.65);
    scene.add(aisle);

    const axisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.045, -3.6),
      new THREE.Vector3(0, 0.045, 7.05),
    ]);
    const axis = new THREE.Line(axisGeometry, new THREE.LineDashedMaterial({ color: 0xe47b12, dashSize: 0.28, gapSize: 0.18 }));
    axis.computeLineDistances();
    scene.add(axis);

    const northArrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 5), new THREE.MeshStandardMaterial({ color: 0xe47b12 }));
    northArrow.rotation.x = Math.PI / 2;
    northArrow.position.set(0, 0.16, 6.72);
    scene.add(northArrow);

    const northLabel = crearEtiqueta("NORTE", { fondo: "#ffffff", color: "#0d2249", borde: "#e47b12", escalaX: 1.15, escalaY: 0.43, fuente: 68 });
    northLabel.position.set(0, 0.52, 6.83);
    scene.add(northLabel);
    const southLabel = crearEtiqueta("SUR · RACK 4 / RACK 5", { fondo: "#0d2249", color: "#ffffff", borde: "#e47b12", escalaX: 2.05, escalaY: 0.5, fuente: 51 });
    southLabel.position.set(0, 0.54, -3.48);
    scene.add(southLabel);

    const orangeMaterial = new THREE.MeshStandardMaterial({ color: 0xd8670b, roughness: 0.38, metalness: 0.38 });
    const darkEdge = new THREE.LineBasicMaterial({ color: dark ? 0x8798b2 : 0x526177, transparent: true, opacity: 0.7 });
    const cellGeometry = new THREE.BoxGeometry(ANCHO_CELDA, ALTO_CELDA, FONDO_CELDA);
    const cellEdges = new THREE.EdgesGeometry(cellGeometry, 18);
    const clickable: THREE.Mesh[] = [];
    const meshesByLocation = new Map<string, THREE.Mesh>();
    meshesByLocationRef.current = meshesByLocation;

    const addBeam = (group: THREE.Group, size: [number, number, number], position: [number, number, number]) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(...size), orangeMaterial);
      beam.position.set(...position);
      beam.castShadow = true;
      beam.receiveShadow = true;
      group.add(beam);
    };

    const addRack = (rack: Rack3DModel) => {
      const x = POSICION_X[rack.spec.codigo];
      const face = rack.spec.lado === "oeste" ? -1 : 1;
      const ext = extremosRack(rack.spec.columnas);
      const totalHeight = BASE_Y + rack.spec.filas * PASO_VERTICAL;
      const group = new THREE.Group();
      group.name = rack.spec.codigo;
      scene.add(group);

      const pairBoundaries = [ext.sur];
      for (let pair = 1; pair < rack.spec.columnas / rack.spec.columnasPorPar; pair += 1) {
        const before = zColumna(pair * 2 - 1) + FONDO_CELDA / 2;
        const after = zColumna(pair * 2) - FONDO_CELDA / 2;
        pairBoundaries.push((before + after) / 2);
      }
      pairBoundaries.push(ext.norte);

      for (const z of pairBoundaries) {
        addBeam(group, [0.09, totalHeight, 0.1], [x - ANCHO_CELDA / 2 - 0.055, totalHeight / 2, z]);
        addBeam(group, [0.09, totalHeight, 0.1], [x + ANCHO_CELDA / 2 + 0.055, totalHeight / 2, z]);
      }
      const beamSegments = new Set<string>();
      for (const cell of rack.celdas) {
        if (cell.esHueco) continue;
        const lowerLevel = rack.spec.filas - 1 - cell.fila;
        for (const level of [lowerLevel, lowerLevel + 1]) {
          const segmentKey = `${cell.columna}:${level}`;
          if (beamSegments.has(segmentKey)) continue;
          beamSegments.add(segmentKey);
          const y = BASE_Y - 0.08 + level * PASO_VERTICAL;
          addBeam(
            group,
            [0.1, 0.1, FONDO_CELDA + 0.14],
            [x + face * (ANCHO_CELDA / 2 + 0.055), y, zColumna(cell.columna)],
          );
        }
      }

      const rackLabel = crearEtiqueta(
        `${nombreRack(rack.spec.codigo)} · ${rack.spec.columnas} COL · ${rack.spec.columnas / rack.spec.columnasPorPar} PARES`,
        { fondo: "#c55a08", color: "#ffffff", borde: "#f59b38", escalaX: 1.62, escalaY: 0.44, fuente: 50 },
      );
      rackLabel.position.set(x, totalHeight + 0.48, ext.centro);
      group.add(rackLabel);

      for (const cell of rack.celdas) {
        const y = yFila(cell.fila, rack.spec.filas);
        const z = zColumna(cell.columna);
        if (cell.esHueco) continue;

        const location = cell.ubicacion;
        const cellLots = location ? (lotsByLoc.get(location.id) ?? []) : [];
        const typeId = cellLots[0]?.expand?.material?.tipo;
        const tipo = typeId ? tipoById[typeId] : undefined;
        const color = colorSeguro(tipo?.color, cellLots.length ? "#27407a" : dark ? "#263953" : "#f4f7fb");
        const selected = !!location && location.id === selectedIdRef.current;
        const mesh = new THREE.Mesh(cellGeometry, materialCelda(color, selected));
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.location = location;
        mesh.userData.selected = selected;
        group.add(mesh);

        const edges = new THREE.LineSegments(cellEdges, darkEdge);
        mesh.add(edges);

        if (location) {
          meshesByLocation.set(location.id, mesh);
          const numero = numeroUbicacion3D(location);
          const primaryPlate = crearPlacaNumero(numero, { face, selected, dark: !!dark });
          mesh.add(primaryPlate);
          const oppositeFace: 1 | -1 = face === 1 ? -1 : 1;
          const oppositePlate = primaryPlate.clone();
          oppositePlate.position.set(oppositeFace * (ANCHO_CELDA / 2 + 0.012), 0, 0);
          oppositePlate.rotation.y = oppositeFace * Math.PI / 2;
          mesh.add(oppositePlate);
          clickable.push(mesh);

          if (location.tag) {
            const tagColor = location.tag === "alergeno" ? 0xc0392b : location.tag === "rechazo" ? 0xcaa000 : 0x5c6679;
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), new THREE.MeshBasicMaterial({ color: tagColor }));
            dot.position.set(face * (ANCHO_CELDA / 2 + 0.055), ALTO_CELDA * 0.29, FONDO_CELDA * 0.27);
            mesh.add(dot);
          }
        }
      }
    };

    racks.forEach(addRack);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hovered: THREE.Mesh | null = null;
    let pointerDown: { x: number; y: number } | null = null;

    const hitAt = (event: PointerEvent): THREE.Mesh | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(clickable, false)[0];
      return hit?.object instanceof THREE.Mesh ? hit.object : null;
    };

    const setHover = (next: THREE.Mesh | null) => {
      if (hovered === next) return;
      if (hovered && hovered.material instanceof THREE.MeshStandardMaterial) {
        hovered.material.emissive.set(hovered.userData.selected ? 0xe47b12 : 0x000000);
        hovered.material.emissiveIntensity = hovered.userData.selected ? 0.42 : 0;
      }
      hovered = next;
      if (hovered && hovered.material instanceof THREE.MeshStandardMaterial) {
        hovered.material.emissive.set(0xf59b38);
        hovered.material.emissiveIntensity = 0.52;
      }
      const location = hovered?.userData.location as Location | undefined;
      setHoveredLabel(location ? etiquetaUbicacion(location) : "");
      renderer.domElement.style.cursor = interactive ? (hovered ? "pointer" : "grab") : "default";
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!interactive) return;
      setHover(hitAt(event));
    };
    const onPointerLeave = () => setHover(null);
    const onPointerDown = (event: PointerEvent) => {
      pointerDown = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!interactive || !pointerDown) return;
      const distance = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
      pointerDown = null;
      if (distance > 5) return;
      const hit = hitAt(event);
      const location = hit?.userData.location as Location | undefined;
      if (location) selectRef.current?.(location);
    };

    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    let frame = 0;
    let previousTime = performance.now();
    let tourTime = 0;
    const animate = (time: number) => {
      const delta = Math.min(0.05, (time - previousTime) / 1000);
      previousTime = time;
      if (!interactive && !pausedRef.current) {
        tourTime += delta;
        const angle = (tourTime % 24) / 24 * Math.PI * 2;
        const lookAhead = target.clone();
        lookAhead.y = 1.9;
        lookAhead.z += Math.sin(angle) * 0.75;
        camera.position.set(
          -1 + Math.sin(angle) * 16,
          8.7 + Math.sin(angle * 2) * 0.9,
          1.45 - Math.cos(angle) * 20,
        );
        camera.lookAt(lookAhead);
      } else if (interactive) {
        controls.update();
      }
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      scene.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.LineSegments) {
          object.geometry?.dispose();
        }
        const material = "material" in object ? object.material : undefined;
        const materials = Array.isArray(material) ? material : material ? [material] : [];
        for (const item of materials) {
          if ("map" in item && item.map instanceof THREE.Texture) item.map.dispose();
          item.dispose();
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
      if (resetCameraRef.current === resetCamera) resetCameraRef.current = null;
      if (meshesByLocationRef.current === meshesByLocation) meshesByLocationRef.current = new Map();
    };
  }, [dark, lotsByLoc, racks, tipoById]);

  const accessibleLocations = useMemo(
    () => racks.flatMap(rack => rack.celdas.map(cell => cell.ubicacion).filter((location): location is Location => !!location)),
    [racks],
  );

  return (
    <div className={`relative h-full overflow-hidden ${dark ? "bg-[#07101e] text-white" : "bg-[#e9eef5] text-navy"}`}
      data-testid="warehouse-layout-3d">
      <div className={`absolute inset-x-0 top-0 h-12 z-30 px-[clamp(14px,1.6vw,28px)] flex items-center justify-between border-b ${dark ? "bg-[#0b1729]/95 border-white/10" : "bg-white/94 border-[#d5dce7]"}`}>
        <div className="min-w-0">
          <div className={`text-[clamp(7px,.62vw,10px)] uppercase tracking-[.2em] font-bold ${dark ? "text-white/45" : "text-ink-500"}`}>
            {onSelectLocation ? "Entorno WebGL 3D interactivo · selecciona un espacio para editar" : "Recorrido WebGL 3D · cámara animada"}
          </div>
          <div className="font-cond text-[clamp(13px,1.15vw,19px)] font-semibold leading-tight">Racks volumétricos · 8 columnas agrupadas de 2 en 2</div>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[clamp(8px,.72vw,11px)] font-bold uppercase tracking-wider">
          <span className="px-2.5 py-1 rounded-full bg-[#e47b12] text-white">Sur · Rack 4 / Rack 5</span>
          <span className={dark ? "text-white/45" : "text-ink-500"}>→</span>
          <span className={`px-2.5 py-1 rounded-full border ${dark ? "border-white/20 bg-white/5" : "border-[#cbd3df] bg-white"}`}>Norte</span>
        </div>
      </div>

      <div ref={hostRef} className="absolute inset-x-0 top-12 bottom-0" />

      {webglError && (
        <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 z-40 rounded-xl border border-red-300 bg-white p-5 text-center text-red-700 shadow-xl">
          {webglError}
        </div>
      )}

      {onSelectLocation && !webglError && (
        <div className={`absolute z-20 left-3 bottom-3 max-w-[min(540px,calc(100%-24px))] rounded-xl border px-3 py-2 shadow-lg backdrop-blur ${dark ? "bg-[#0b1729]/88 border-white/15" : "bg-white/90 border-[#cbd3df]"}`}>
          <div className="flex items-center gap-3">
            <button type="button" className="btn btn-sm btn-secondary whitespace-nowrap" onClick={() => resetCameraRef.current?.()}>
              ↻ Vista inicial
            </button>
            <span className={`text-[11px] leading-snug ${dark ? "text-white/65" : "text-ink-600"}`}>
              Arrastra para rotar · rueda para zoom · botón derecho para desplazar · clic para editar
            </span>
          </div>
          {hoveredLabel && <div className="mt-1.5 font-cond font-semibold text-sm text-[#e47b12]">{hoveredLabel}</div>}
        </div>
      )}

      {onSelectLocation && (
        <div className="sr-only" aria-label="Ubicaciones disponibles en la escena 3D">
          {accessibleLocations.map(location => (
            <button key={location.id} type="button" onClick={() => onSelectLocation(location)}>
              {etiquetaUbicacion(location)}. Abrir edición
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
