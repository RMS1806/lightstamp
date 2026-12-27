// The 3D head: the hero on the page, and the stand-in for people without a camera.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let model;
const loadModel = () => (model ??= Promise.all([
  new GLTFLoader().loadAsync('/models/head.glb'),
  new THREE.TextureLoader().loadAsync('/models/head-normal.jpg'),
]).then(([gltf, normal]) => {
  const geometry = gltf.scene.children.find((c) => c.isMesh)?.geometry ?? gltf.scene.children[0].geometry;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  geometry.translate(-(min.x + max.x) / 2, -(min.y + max.y) / 2, -(min.z + max.z) / 2);
  const s = 2 / (max.y - min.y);
  geometry.scale(s, s, s);
  return { geometry, normal };
}));

// asCamera: a dim room seen by a webcam, where the left of the screen lights the right of the picture.
export async function createHead(canvas, { asCamera = false } = {}) {
  const { geometry, normal } = await loadModel();
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: !asCamera, antialias: true, powerPreference: 'low-power' });
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.1, 50);
  const head = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: asCamera ? 0xb98468 : 0xe9e6ea, roughness: asCamera ? 0.6 : 0.78, normalMap: normal, normalScale: new THREE.Vector2(0.9, 0.9) }));
  scene.add(head);
  const side = asCamera ? 1 : -1;
  const left = new THREE.DirectionalLight(0xffffff, asCamera ? 2.7 : 3.1);
  const right = left.clone();
  left.position.set(side * 3, 0.5, asCamera ? 2.6 : 0.9);
  right.position.set(-side * 3, 0.5, asCamera ? 2.6 : 0.9);
  scene.add(left, right, new THREE.HemisphereLight(0xffffff, 0x8a8290, asCamera ? 1.3 : 0.32));
  if (asCamera) {
    scene.background = new THREE.Color(0x24211f);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 16), new THREE.MeshBasicMaterial({ color: 0x3a3531 }));
    wall.position.z = -5;
    scene.add(wall);
  }
  const look = { x: 0, y: 0 };
  let w = 0; let h = 0;
  return {
    look,
    render(l, r, t) {
      if (canvas.clientWidth && (canvas.clientWidth !== w || canvas.clientHeight !== h)) {
        w = canvas.clientWidth; h = canvas.clientHeight;
        renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        const tall = w < 720;
        // Moves the head off centre without distorting it: right of the headline, or above it on a phone.
        camera.setViewOffset(w, h, tall ? 0 : -w * 0.225, tall ? h * 0.225 : -h * 0.035, w, h);
        camera.position.z = tall ? 8.6 : w < 1200 ? 4.9 : 4.3;
        camera.updateProjectionMatrix();
      }
      if (asCamera) {
        head.rotation.set(0.04 * Math.sin(t * 1.3), 0.16 * Math.sin(t * 0.7), 0.02 * Math.sin(t));
        head.position.set(0.05 * Math.sin(t * 0.5), -0.02, 0);
        camera.position.z = 4;
      } else {
        head.rotation.y += (look.x * 0.42 - head.rotation.y) * 0.07;
        head.rotation.x += (look.y * 0.1 - head.rotation.x) * 0.07;
      }
      left.color.setRGB(...l);
      right.color.setRGB(...r);
      renderer.render(scene, camera);
    },
    dispose() { renderer.dispose(); renderer.forceContextLoss(); },
  };
}
