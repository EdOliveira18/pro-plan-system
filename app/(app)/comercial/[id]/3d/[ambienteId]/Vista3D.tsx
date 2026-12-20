"use client";
import { useEffect } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, Edges } from "@react-three/drei";
import { Vector3, type PerspectiveCamera } from "three";
import type { Caixa, Papel } from "@/lib/cena3d";

const MM = 0.001;
export type ModuloVista = { id: string; x: number; y: number; z: number; largura: number; altura: number; cor: string; caixas: Caixa[] };
export type Capturar = () => Promise<Blob | null>;

const INTERNO: Papel[] = ["fundo", "lado_gaveta", "traseira_gaveta", "fundo_gaveta"];

// Entrega pra tela uma função que tira a foto do canvas (usada pelo "Gerar render")
function Captura({ registrar }: { registrar: (f: Capturar | null) => void }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    registrar(() => new Promise<Blob | null>((ok) => { gl.render(scene, camera); gl.domElement.toBlob(ok, "image/png"); }));
    return () => registrar(null);
  }, [gl, scene, camera, registrar]);
  return null;
}

// Mantém o projeto inteiro no quadro: quando o tamanho total muda (módulo novo, medida alterada), aproxima ou
// afasta a câmera sem mexer no ângulo que a pessoa escolheu.
function Enquadrar({ x0, x1, topo }: { x0: number; x1: number; topo: number }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update: () => void } | null;
  const largura = useThree((s) => s.size.width), altura = useThree((s) => s.size.height);
  useEffect(() => {
    if (!controls || !largura || !altura) return;
    const alvo = new Vector3((x0 + x1) / 2, topo / 2, 0.3);
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(0.4, 0.25, 1);
    dir.normalize();
    const t = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max((topo / 2 + 0.25) / t, ((x1 - x0) / 2 + 0.45) / (t * (largura / altura))) + 0.9;
    camera.position.copy(alvo).addScaledVector(dir, dist);
    controls.target.copy(alvo);
    controls.update();
  }, [camera, controls, x0, x1, topo, largura, altura]);
  return null;
}

export default function Vista3D(p: {
  modulos: ModuloVista[]; corPuxador: string; selecionado: string | null;
  onSelecionar: (id: string) => void; registrarCaptura: (f: Capturar | null) => void;
}) {
  const vazio = p.modulos.length === 0;
  const x0 = vazio ? 0 : Math.min(...p.modulos.map((m) => m.x * MM));
  const x1 = vazio ? 1.2 : Math.max(...p.modulos.map((m) => (m.x + m.largura) * MM));
  const topo = vazio ? 2.2 : Math.max(...p.modulos.map((m) => (m.y + m.altura) * MM));
  const cx = (x0 + x1) / 2, larguraTotal = x1 - x0;
  return (
    <Canvas camera={{ position: [1.8, 1.1, 4], fov: 40, near: 0.05, far: 200 }} flat gl={{ preserveDrawingBuffer: true, antialias: true }} dpr={[1, 2]}>
      <color attach="background" args={["#F4F2ED"]} />
      {/* sem tone mapping ("flat") e com esta luz, a frente do móvel sai praticamente na cor escolhida na paleta */}
      <ambientLight intensity={1.5} />
      <directionalLight position={[cx + 3, 5, 5]} intensity={2.2} />
      <directionalLight position={[cx - 4, 3, 2]} intensity={0.5} />
      {/* parede de fundo e piso, só pra dar referência de escala */}
      <mesh position={[cx, 3, -0.005]}><planeGeometry args={[larguraTotal + 40, 6]} /><meshStandardMaterial color="#ECE8E0" /></mesh>
      <mesh position={[cx, 0, 15]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[larguraTotal + 40, 30]} /><meshStandardMaterial color="#CFC8BB" /></mesh>

      {p.modulos.map((m) => {
        const sel = m.id === p.selecionado;
        return (
          <group key={m.id} position={[m.x * MM, m.y * MM, m.z * MM]} onClick={(e) => { e.stopPropagation(); p.onSelecionar(m.id); }}>
            {m.caixas.map((c, i) => (
              <mesh key={i} position={[c.x * MM, c.y * MM, c.z * MM]}>
                <boxGeometry args={[c.lx * MM, c.ly * MM, c.lz * MM]} />
                <meshStandardMaterial color={c.papel === "puxador" ? p.corPuxador : INTERNO.includes(c.papel) ? "#EFECE6" : m.cor} roughness={c.papel === "puxador" ? 0.35 : 0.75} metalness={c.papel === "puxador" ? 0.6 : 0} />
                <Edges color={sel ? "#12806F" : "#5F5A52"} lineWidth={sel ? 2.2 : 1} />
              </mesh>
            ))}
          </group>
        );
      })}
      <OrbitControls makeDefault maxPolarAngle={Math.PI / 2 - 0.02} minDistance={0.8} maxDistance={40} />
      <Enquadrar x0={x0} x1={x1} topo={topo} />
      <Captura registrar={p.registrarCaptura} />
    </Canvas>
  );
}
