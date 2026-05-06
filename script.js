import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

// --- Configuración de la escena 3D ---
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050510);
scene.fog = new THREE.FogExp2(0x050510, 0.003);

// Cámara
const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 1000);
camera.position.set(12, 8, 15);
camera.lookAt(0, 0, 5);

// Renderers
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.shadowMap.enabled = true;
container.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(container.clientWidth, container.clientHeight);
labelRenderer.domElement.style.position = 'absolute';
labelRenderer.domElement.style.top = '0px';
labelRenderer.domElement.style.left = '0px';
labelRenderer.domElement.style.pointerEvents = 'none';
container.appendChild(labelRenderer.domElement);

// Controles de órbita
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.autoRotate = false;
controls.enableZoom = true;
controls.enablePan = true;
controls.target.set(0, 0, 5);

// --- Luces ---
const ambientLight = new THREE.AmbientLight(0x404060);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 1);
dirLight.position.set(5, 10, 7);
scene.add(dirLight);
const backLight = new THREE.PointLight(0x3366ff, 0.5);
backLight.position.set(-2, 3, -5);
scene.add(backLight);

// --- Ejes de referencia (opcional) ---
const axesHelper = new THREE.AxesHelper(8);
axesHelper.material.transparent = true;
axesHelper.material.opacity = 0.15;
scene.add(axesHelper);

// --- Grilla de piso ---
const gridHelper = new THREE.GridHelper(25, 20, 0x44aaff, 0x335588);
gridHelper.position.y = -2;
gridHelper.material.transparent = true;
gridHelper.material.opacity = 0.3;
scene.add(gridHelper);

// --- Variables globales ---
let particleSystem = null;      // Points object
let currentParticles = [];      // Array de posiciones {x, y, z}
let magnetMeshes = [];
let screenMeshes = [];

// --- Definir geometría del acelerador (imanes y detectores) ---
function createAcceleratorGeometry() {
    // Eliminar elementos previos
    magnetMeshes.forEach(m => scene.remove(m));
    screenMeshes.forEach(s => scene.remove(s));
    
    // Posiciones a lo largo del eje Z (de -3 a 12)
    const magnetPositions = [
        { z: 0.5, strength: 0, color: 0x33ff66, name: 'Quad 1' },
        { z: 3.5, strength: 0, color: 0x33ff66, name: 'Quad 2' },
        { z: 6.5, strength: 0, color: 0x33ff66, name: 'Quad 3' }
    ];
    
    const screenPositions = [
        { z: -1.5, color: 0xffaa33, name: 'Screen 1' },
        { z: 2.0, color: 0xffaa33, name: 'Screen 2' },
        { z: 5.0, color: 0xffaa33, name: 'Screen 3' },
        { z: 9.0, color: 0xffaa33, name: 'Final Screen' }
    ];
    
    // Crear imanes (toroides / cilindros)
    magnetPositions.forEach(pos => {
        const geometry = new THREE.TorusGeometry(0.6, 0.12, 32, 64);
        const material = new THREE.MeshStandardMaterial({ color: pos.color, emissive: 0x226600, metalness: 0.8 });
        const magnet = new THREE.Mesh(geometry, material);
        magnet.position.set(0, 0, pos.z);
        magnet.rotation.x = Math.PI / 2;
        scene.add(magnet);
        magnetMeshes.push(magnet);
        
        // Etiqueta CSS2D
        const div = document.createElement('div');
        div.textContent = pos.name;
        div.style.color = '#aaffaa';
        div.style.fontSize = '12px';
        div.style.fontWeight = 'bold';
        div.style.textShadow = '1px 1px 0px black';
        div.style.background = 'rgba(0,0,0,0.6)';
        div.style.padding = '2px 6px';
        div.style.borderRadius = '12px';
        const label = new CSS2DObject(div);
        label.position.set(0, 0.9, pos.z);
        scene.add(label);
    });
    
    // Crear detectores (discos brillantes)
    screenPositions.forEach(pos => {
        const geometry = new THREE.CylinderGeometry(0.7, 0.7, 0.05, 24);
        const material = new THREE.MeshStandardMaterial({ color: pos.color, emissive: 0x442200, metalness: 0.3 });
        const screen = new THREE.Mesh(geometry, material);
        screen.position.set(0, 0, pos.z);
        scene.add(screen);
        screenMeshes.push(screen);
        
        const div = document.createElement('div');
        div.textContent = pos.name;
        div.style.color = '#ffcc88';
        div.style.fontSize = '10px';
        div.style.background = 'rgba(0,0,0,0.5)';
        div.style.padding = '1px 4px';
        div.style.borderRadius = '8px';
        const label = new CSS2DObject(div);
        label.position.set(0, 0.6, pos.z);
        scene.add(label);
    });
}

// --- Simulación física: calcula trayectorias de partículas ---
function simulateParticles(energyMeV, magnetK1, numParticles, betaFocus) {
    // Parámetros físicos simplificados (modelo de transporte lineal)
    const zPositions = [];
    const xPositions = [];
    const yPositions = [];
    
    // Energía afecta la "rigidez" magnética
    const rigidity = energyMeV * 0.33; // factor arbitrario
    
    // Posiciones de imanes y detectores
    const magnetZ = [0.5, 3.5, 6.5];
    const screenZ = [-1.5, 2.0, 5.0, 9.0];
    
    // Generar partículas iniciales con distribución gaussiana
    let lostParticles = 0;
    let finalPositions = [];
    
    for (let i = 0; i < numParticles; i++) {
        // Posición inicial (x,y) con desviación basada en betaFocus
        const sigma = 0.3 / Math.sqrt(betaFocus);
        let x = (Math.random() - 0.5) * sigma * 2;
        let y = (Math.random() - 0.5) * sigma * 2;
        
        // Ángulo inicial pequeño
        let px = (Math.random() - 0.5) * 0.05;
        let py = (Math.random() - 0.5) * 0.05;
        
        let z = -2.0;
        const step = 0.08;
        let lost = false;
        let lastValid = { x, y, z: -2 };
        
        // Almacenar puntos de trayectoria (solo algunos para visualización)
        const trajectory = [{ x, y, z }];
        
        while (z < 10.0 && !lost) {
            z += step;
            
            // Efecto de imanes en posiciones específicas
            let k_eff = 0;
            for (let mz of magnetZ) {
                if (Math.abs(z - mz) < 0.25) {
                    k_eff = magnetK1 / rigidity;
                }
            }
            
            // Ecuaciones de movimiento simplificadas (fuerza de cuadrupolo)
            let Fx = -k_eff * x;
            let Fy = k_eff * y;
            
            px += Fx * step * 0.5;
            py += Fy * step * 0.5;
            x += px * step;
            y += py * step;
            
            // Verificar pérdida (si se aleja más de 2 unidades del eje)
            if (Math.abs(x) > 2.2 || Math.abs(y) > 2.2) {
                lost = true;
                lostParticles++;
                break;
            }
            
            // Guardar cada cierto avance
            if (trajectory.length < 50 || z % 0.5 < step) {
                trajectory.push({ x, y, z });
            }
            lastValid = { x, y, z };
        }
        
        if (!lost) {
            finalPositions.push({ x: lastValid.x, y: lastValid.y, z: lastValid.z });
        }
        
        // Agregar puntos de la trayectoria (para visualización)
        for (let pt of trajectory) {
            zPositions.push(pt.z);
            xPositions.push(pt.x);
            yPositions.push(pt.y);
        }
    }
    
    // Calcular estadísticas
    const successRate = ((numParticles - lostParticles) / numParticles * 100).toFixed(1);
    const avgEnergy = energyMeV; // simplificado
    
    return {
        positions: { x: xPositions, y: yPositions, z: zPositions },
        finalPositions,
        lostParticles,
        successRate,
        avgEnergy
    };
}

// --- Visualizar partículas en 3D ---
function updateParticleVisualization(simResult, numParticles) {
    if (particleSystem) {
        scene.remove(particleSystem);
    }
    
    const positions = simResult.positions;
    const count = positions.x.length;
    
    if (count === 0) return;
    
    const geometry = new THREE.BufferGeometry();
    const vertices = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        vertices[i*3] = positions.x[i];
        vertices[i*3+1] = positions.y[i];
        vertices[i*3+2] = positions.z[i];
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    
    const material = new THREE.PointsMaterial({
        color: 0xff6699,
        size: 0.08,
        transparent: true,
        blending: THREE.AdditiveBlending
    });
    
    particleSystem = new THREE.Points(geometry, material);
    scene.add(particleSystem);
    
    // También añadir esferas en puntos finales
    if (simResult.finalPositions.length > 0) {
        const endGeo = new THREE.BufferGeometry();
        const endVerts = [];
        simResult.finalPositions.forEach(p => {
            endVerts.push(p.x, p.y, p.z);
        });
        endGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(endVerts), 3));
        const endMaterial = new THREE.PointsMaterial({ color: 0xffaa44, size: 0.12 });
        const endPoints = new THREE.Points(endGeo, endMaterial);
        scene.add(endPoints);
        // Guardar para limpiar después
        setTimeout(() => scene.remove(endPoints), 100);
    }
}

// --- Actualizar panel de estadísticas ---
function updateStatsUI(simResult) {
    document.getElementById('statParticles').innerText = simResult.finalPositions.length;
    document.getElementById('statLost').innerText = simResult.lostParticles;
    document.getElementById('statSuccess').innerText = simResult.successRate;
    document.getElementById('statEnergy').innerText = simResult.avgEnergy;
}

// --- Evento principal de simulación ---
function runSimulation() {
    // Obtener valores de los controles
    const energy = parseFloat(document.getElementById('beamEnergy').value);
    const magnetK = parseFloat(document.getElementById('magnetStrength').value);
    const numParticles = parseInt(document.getElementById('numParticles').value);
    const betaFocus = parseFloat(document.getElementById('beamFocus').value);
    
    // Actualizar displays
    document.getElementById('energyValue').innerText = energy + ' MeV';
    document.getElementById('magnetValue').innerText = magnetK.toFixed(2);
    document.getElementById('particlesValue').innerText = numParticles;
    document.getElementById('focusValue').innerText = betaFocus.toFixed(1);
    
    // Simular
    const result = simulateParticles(energy, magnetK, numParticles, betaFocus);
    
    // Visualizar
    updateParticleVisualization(result, numParticles);
    
    // Actualizar estadísticas
    updateStatsUI(result);
    
    // Animación sutil de los imanes según fuerza del campo
    magnetMeshes.forEach((magnet, idx) => {
        const intensity = Math.min(0.5, Math.abs(magnetK) / 10);
        magnet.material.emissiveIntensity = intensity;
        magnet.scale.setScalar(1 + Math.abs(magnetK) * 0.03);
    });
}

// --- Resetear vista de cámara ---
function resetCameraView() {
    camera.position.set(12, 8, 15);
    controls.target.set(0, 0, 5);
    controls.update();
}

// --- Animación principal (loop) ---
function animate() {
    requestAnimationFrame(animate);
    controls.update(); // actualiza la cámara si hay interacción
    
    // Pequeña rotación automática opcional (desactivada por defecto)
    // if (!controls.autoRotate) { ... }
    
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
}

// --- Inicialización completa ---
function init() {
    createAcceleratorGeometry();
    animate();
    
    // Configurar listeners
    document.getElementById('simulateBtn').addEventListener('click', runSimulation);
    document.getElementById('resetViewBtn').addEventListener('click', resetCameraView);
    
    // Ejecutar simulación por defecto
    setTimeout(() => {
        runSimulation();
    }, 500);
    
    // Ajustar tamaño de ventana
    window.addEventListener('resize', onWindowResize, false);
    function onWindowResize() {
        const width = container.clientWidth;
        const height = container.clientHeight;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
        labelRenderer.setSize(width, height);
    }
}

// Iniciar todo
init();