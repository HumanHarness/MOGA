import * as THREE from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
export async function mount(canvas, base) {
  // The PMD callback returns its mesh while the toon ramp is still decoding.
  const manager = new THREE.LoadingManager();
  const texturesReady = new Promise((resolve, reject) => {
    manager.onLoad = resolve;
    manager.onError = (url) => reject(new Error('Failed to load MMD resource ' + url));
  });
  const loader = new MMDLoader(manager);
  const [model] = await Promise.all([loader.loadAsync(new URL('stagebot.pmd', base).href), texturesReady]);
  // MMDLoader leaves empty morph buffers on a skeleton-only PMD; r169 enables the shader if the buffer exists.
  for (const [key, attrs] of Object.entries(model.geometry.morphAttributes)) if (!attrs.length) delete model.geometry.morphAttributes[key];
  const motion = await new Promise((resolve, reject) => loader.loadAnimation(new URL('step.vmd', base).href, model, resolve, undefined, reject));
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(window.MOGA_CODE.width, window.MOGA_CODE.height, false);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff5dc, 0x89baff, 2.2));
  const key = new THREE.DirectionalLight(0xffedce, 2.8);
  key.position.set(3, 7, 5);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(35, canvas.width / canvas.height, 0.1, 50);
  const mixers = [];
  for (let i = -2; i <= 2; i++) {
    const bot = i === 0 ? model : clone(model);
    bot.position.set(i * 1.22, 0, -Math.abs(i) * 0.55);
    scene.add(bot);
    const mixer = new THREE.AnimationMixer(bot);
    mixer.clipAction(motion).play();
    mixers.push(mixer);
  }
  return (t, p) => {
    const a = (p.yaw * Math.PI) / 180;
    camera.position.set(Math.sin(a) * p.radius, p.lift, Math.cos(a) * p.radius);
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(0, 1.36, 0);
    mixers.forEach((m, i) => m.setTime(t + i * 0.15));
    renderer.render(scene, camera);
    window.mmdProbe = {
      material: 'toon-verified',
      t,
      yaw: p.yaw,
      radius: p.radius,
      lift: p.lift,
      fov: p.fov,
      triangles: renderer.info.render.triangles,
      bones: model.skeleton.bones.length,
      pose: model.skeleton.bones[3].quaternion.toArray(),
    };
    if (parent !== window) parent.postMessage({ fixturePose: window.mmdProbe }, '*');
  };
}
