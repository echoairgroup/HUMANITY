/* HUMANITY · Globe Rush 3D runtime
   Real country polygons are rendered onto a globe texture from the bundled GeoJSON.
   If WebGL or the Three.js CDN is unavailable, the existing SVG/CSS globe remains visible. */
(function () {
  'use strict';

  const THREE = window.THREE;
  const noop = function () {};
  if (!THREE) {
    window.HumanityGlobeRush3D = { pass: noop, setHolder: noop, setPressure: noop, explode: noop, reset: noop };
    return;
  }

  const reducedMotion = () => document.body.classList.contains('reduce-motion') ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let texturePromise = null;
  let matchWorld = null;
  let lobbyWorld = null;

  function makeWorldTexture() {
    if (texturePromise) return texturePromise;
    texturePromise = fetch('./world-countries.geojson', { cache: 'force-cache' })
      .then(response => {
        if (!response.ok) throw new Error('Country geometry unavailable');
        return response.json();
      })
      .then(geo => {
        const canvas = document.createElement('canvas');
        canvas.width = 2048;
        canvas.height = 1024;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Canvas texture unavailable');
        context.fillStyle = '#0a3153';
        context.fillRect(0, 0, canvas.width, canvas.height);

        const palette = ['#2a9d82', '#329f87', '#258d7e', '#41a98c', '#2e927f', '#3aa58b'];
        const features = Array.isArray(geo.features) ? geo.features : [];
        const drawPolygon = (polygon, fill) => {
          if (!Array.isArray(polygon)) return;
          context.beginPath();
          polygon.forEach(ring => {
            if (!Array.isArray(ring) || ring.length < 3) return;
            let previousX = null;
            ring.forEach((point, index) => {
              if (!Array.isArray(point) || point.length < 2) return;
              const longitude = Number(point[0]);
              const latitude = Number(point[1]);
              if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;
              const x = ((longitude + 180) / 360) * canvas.width;
              const y = ((90 - Math.max(-90, Math.min(90, latitude))) / 180) * canvas.height;
              if (index && previousX !== null && Math.abs(x - previousX) > canvas.width * 0.5) {
                context.moveTo(x, y);
              } else if (index === 0) {
                context.moveTo(x, y);
              } else {
                context.lineTo(x, y);
              }
              previousX = x;
            });
            context.closePath();
          });
          context.fillStyle = fill;
          context.fill('evenodd');
          context.strokeStyle = 'rgba(177, 235, 220, 0.48)';
          context.lineWidth = 1.1;
          context.stroke();
        };

        features.forEach((feature, index) => {
          const geometry = feature && feature.geometry;
          if (!geometry || !geometry.coordinates) return;
          const fill = palette[index % palette.length];
          if (geometry.type === 'Polygon') drawPolygon(geometry.coordinates, fill);
          else if (geometry.type === 'MultiPolygon') geometry.coordinates.forEach(polygon => drawPolygon(polygon, fill));
        });

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        texture.needsUpdate = true;
        return texture;
      })
      .catch(error => {
        console.warn('HUMANITY 3D globe is using its visual fallback:', error.message);
        return null;
      });
    return texturePromise;
  }

  function addStars(scene, count) {
    const positions = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
      const radius = 11 + Math.random() * 18;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[index * 3 + 1] = radius * Math.cos(phi);
      positions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({ color: 0xb9e8ff, size: 0.035, transparent: true, opacity: 0.8, sizeAttenuation: true });
    const stars = new THREE.Points(geometry, material);
    scene.add(stars);
    return stars;
  }

  function buildEarth(scene, texture, radius) {
    const group = new THREE.Group();
    const geometry = new THREE.SphereGeometry(radius, 72, 54);
    const material = new THREE.MeshStandardMaterial({
      color: texture ? 0xffffff : 0x268b89,
      map: texture || null,
      roughness: 0.94,
      metalness: 0.015
    });
    const globe = new THREE.Mesh(geometry, material);
    group.add(globe);

    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.045, 48, 36),
      new THREE.MeshBasicMaterial({ color: 0x64c9f3, transparent: true, opacity: 0.2, side: THREE.BackSide })
    );
    group.add(atmosphere);

    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.11, 40, 30),
      new THREE.MeshBasicMaterial({ color: 0x2c8ce4, transparent: true, opacity: 0.065, side: THREE.BackSide })
    );
    group.add(glow);

    const ringA = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 1.28, 0.012, 8, 160),
      new THREE.MeshBasicMaterial({ color: 0x76d7f0, transparent: true, opacity: 0.42 })
    );
    ringA.rotation.x = Math.PI * 0.38;
    ringA.rotation.y = -0.22;
    group.add(ringA);

    const ringB = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 1.43, 0.008, 6, 160),
      new THREE.MeshBasicMaterial({ color: 0xe9bd82, transparent: true, opacity: 0.3 })
    );
    ringB.rotation.x = Math.PI * 0.58;
    ringB.rotation.y = 0.54;
    group.add(ringB);
    scene.add(group);
    return { group, globe, atmosphere, ringA, ringB };
  }

  function buildWorld(container, options, texture) {
    if (!container) return null;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'low-power',
        premultipliedAlpha: true
      });
    } catch (error) {
      console.warn('HUMANITY could not create a WebGL scene:', error.message);
      return null;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(options.fov, 1, 0.1, 100);
    camera.position.set(0, 0, options.distance);
    camera.lookAt(0, 0, 0);

    const ambient = new THREE.AmbientLight(0x8db8db, 1.35);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.25);
    keyLight.position.set(-4.5, 5, 7);
    const rimLight = new THREE.PointLight(0x3aa9f4, 2.2, 20);
    rimLight.position.set(4, -2, 4);
    scene.add(ambient, keyLight, rimLight);

    const earth = buildEarth(scene, texture, options.radius);
    const stars = options.stars ? addStars(scene, options.stars) : null;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.className = 'humanity-3d-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(renderer.domElement);
    container.dataset.threeReady = 'true';

    const world = {
      container,
      renderer,
      scene,
      camera,
      earth,
      stars,
      width: 0,
      height: 0,
      disposed: false,
      pendingHolderId: null,
      resize() {
        const bounds = container.getBoundingClientRect();
        const width = Math.max(1, Math.round(bounds.width));
        const height = Math.max(1, Math.round(bounds.height));
        if (width === this.width && height === this.height) return;
        this.width = width;
        this.height = height;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
    };
    world.resize();
    return world;
  }

  function markerPosition(world, playerId, inward = 0.16) {
    const marker = world && [...world.container.querySelectorAll('.orb-player-marker')].find(item => item.dataset.playerId === String(playerId));
    if (!marker) return null;
    const stageRect = world.container.getBoundingClientRect();
    const markerRect = marker.getBoundingClientRect();
    if (stageRect.width < 2 || stageRect.height < 2 || markerRect.width < 2 || markerRect.height < 2) return null;
    const centerX = markerRect.left + markerRect.width / 2;
    const centerY = markerRect.top + markerRect.height / 2;
    const targetX = centerX + (stageRect.left + stageRect.width / 2 - centerX) * inward;
    const targetY = centerY + (stageRect.top + stageRect.height / 2 - centerY) * inward;
    const fovRadians = THREE.MathUtils.degToRad(world.camera.fov);
    const distance = world.camera.position.z - 1.55;
    const visibleHeight = 2 * Math.tan(fovRadians / 2) * distance;
    const visibleWidth = visibleHeight * world.camera.aspect;
    return new THREE.Vector3(
      ((targetX - stageRect.left) / stageRect.width - 0.5) * visibleWidth,
      (0.5 - (targetY - stageRect.top) / stageRect.height) * visibleHeight,
      1.55
    );
  }

  function createMatchOrb(world, texture) {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 44, 32),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texture || null,
        emissive: 0x268dd8,
        emissiveIntensity: 0.8,
        metalness: 0.14,
        roughness: 0.32
      })
    );
    group.add(core);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.57, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0x53c9f5, transparent: true, opacity: 0.13, side: THREE.BackSide })
    );
    group.add(halo);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.64, 0.018, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0xffd18c, transparent: true, opacity: 0.86 })
    );
    ring.rotation.x = Math.PI * 0.42;
    group.add(ring);
    world.scene.add(group);
    return { group, core, halo, ring };
  }

  function init() {
    const matchContainer = document.getElementById('orb-stage');
    const lobbyContainer = document.querySelector('#party-room .planet-earth-wrap');
    if (!matchContainer && !lobbyContainer) return;

    makeWorldTexture().then(texture => {
      if (!texture) return;
      if (matchContainer && !matchWorld) {
        matchWorld = buildWorld(matchContainer, { fov: 40, distance: 9.1, radius: 1.12, stars: 420 }, texture);
        if (matchWorld) {
          matchWorld.orb = createMatchOrb(matchWorld, texture);
          matchWorld.flight = null;
          matchWorld.pressure = 0;
          window.HumanityGlobeRush3D.syncPlayers();
        }
      }
      if (lobbyContainer && !lobbyWorld) {
        lobbyWorld = buildWorld(lobbyContainer, { fov: 39, distance: 5.2, radius: 1.55, stars: 0 }, texture);
      }
    });
  }

  function pass(fromId, toId) {
    if (!matchWorld || !matchWorld.orb || !toId) return;
    const from = fromId ? markerPosition(matchWorld, fromId) : matchWorld.orb.group.position.clone();
    const to = markerPosition(matchWorld, toId);
    if (!to) {
      matchWorld.pendingHolderId = toId;
      return;
    }
    const start = from || matchWorld.orb.group.position.clone();
    const middle = start.clone().lerp(to, 0.5);
    const lift = Math.min(1.7, 0.65 + start.distanceTo(to) * 0.13);
    const controlA = middle.clone().add(new THREE.Vector3(0, lift, 1.3));
    const controlB = middle.clone().add(new THREE.Vector3(0, lift * 0.72, 1.3));
    const curve = new THREE.CatmullRomCurve3([start, controlA, controlB, to]);
    matchWorld.flight = { curve, startedAt: performance.now(), duration: reducedMotion() ? 1 : 820 };
    matchWorld.pendingHolderId = null;
    matchWorld.orb.group.visible = true;
  }

  function setHolder(playerId) {
    if (!matchWorld || !matchWorld.orb || !playerId) return;
    const position = markerPosition(matchWorld, playerId);
    if (!position) {
      matchWorld.pendingHolderId = playerId;
      return;
    }
    matchWorld.pendingHolderId = null;
    matchWorld.flight = null;
    matchWorld.orb.group.position.copy(position);
    matchWorld.orb.group.visible = true;
  }

  function setPressure(remainingMs, durationMs) {
    if (!matchWorld || !matchWorld.orb) return;
    const remaining = Math.max(0, Number(remainingMs) || 0);
    const duration = Math.max(1, Number(durationMs) || 20000);
    matchWorld.pressure = Math.max(0, Math.min(1, (5000 - remaining) / 5000));
    const color = new THREE.Color(0x9feaff).lerp(new THREE.Color(0xff6e79), matchWorld.pressure);
    matchWorld.orb.core.material.emissive.copy(color);
    matchWorld.orb.core.material.color.copy(color).lerp(new THREE.Color(0xffffff), 0.3);
    matchWorld.orb.ring.material.color.copy(color);
  }

  function explode() {
    if (!matchWorld || !matchWorld.orb) return;
    const position = matchWorld.orb.group.position.clone();
    const count = 54;
    const values = new Float32Array(count * 3);
    const velocities = [];
    for (let index = 0; index < count; index += 1) {
      values[index * 3] = position.x;
      values[index * 3 + 1] = position.y;
      values[index * 3 + 2] = position.z;
      const direction = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.2).normalize();
      velocities.push(direction.multiplyScalar(1.3 + Math.random() * 2.6));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(values, 3));
    const material = new THREE.PointsMaterial({ color: 0x9eeaff, size: 0.09, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const particles = new THREE.Points(geometry, material);
    matchWorld.scene.add(particles);
    matchWorld.burst = { particles, velocities, startedAt: performance.now(), duration: 720 };
    matchWorld.orb.group.visible = false;
  }

  function reset() {
    if (!matchWorld || !matchWorld.orb) return;
    matchWorld.flight = null;
    matchWorld.orb.group.visible = true;
    matchWorld.orb.group.position.set(0, 0, 1.55);
    matchWorld.orb.group.scale.setScalar(1);
    matchWorld.pressure = 0;
  }

  function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const still = reducedMotion();

    [matchWorld, lobbyWorld].forEach((world, index) => {
      if (!world || world.disposed || document.hidden || !world.container.getBoundingClientRect().width) return;
      world.resize();
      if (!still) {
        world.earth.globe.rotation.y += index === 0 ? 0.0009 : 0.0016;
        world.earth.group.rotation.z = Math.sin(now * 0.00018) * 0.025;
        if (world.earth.ringA) world.earth.ringA.rotation.z += 0.00035;
        if (world.earth.ringB) world.earth.ringB.rotation.z -= 0.00022;
        if (world.stars) world.stars.rotation.y += 0.00004;
      }

      if (world === matchWorld && world.orb) {
        if (world.pendingHolderId && !world.flight) {
          const pendingHolderId = world.pendingHolderId;
          setHolder(pendingHolderId);
        }
        const orb = world.orb;
        if (world.flight) {
          const progress = Math.min(1, (now - world.flight.startedAt) / world.flight.duration);
          const eased = 1 - Math.pow(1 - progress, 3);
          orb.group.position.copy(world.flight.curve.getPoint(eased));
          orb.group.rotation.y += still ? 0 : 0.035;
          orb.group.scale.setScalar(1 + Math.sin(progress * Math.PI) * 0.24);
          if (progress >= 1) world.flight = null;
        } else if (orb.group.visible) {
          const pulse = still ? 1 : 1 + Math.sin(now * (0.003 + world.pressure * 0.004)) * (0.025 + world.pressure * 0.085);
          orb.group.scale.setScalar(pulse);
          if (!still) orb.group.rotation.y += 0.003;
        }
        if (world.burst) {
          const elapsed = Math.min(1, (now - world.burst.startedAt) / world.burst.duration);
          const attribute = world.burst.particles.geometry.getAttribute('position');
          for (let index = 0; index < world.burst.velocities.length; index += 1) {
            const velocity = world.burst.velocities[index];
            attribute.array[index * 3] += velocity.x * 0.016;
            attribute.array[index * 3 + 1] += velocity.y * 0.016;
            attribute.array[index * 3 + 2] += velocity.z * 0.016;
          }
          attribute.needsUpdate = true;
          world.burst.particles.material.opacity = 1 - elapsed;
          if (elapsed >= 1) {
            world.scene.remove(world.burst.particles);
            world.burst.particles.geometry.dispose();
            world.burst.particles.material.dispose();
            world.burst = null;
          }
        }
      }
      world.renderer.render(world.scene, world.camera);
    });
  }

  window.HumanityGlobeRush3D = {
    pass,
    setHolder,
    setPressure,
    explode,
    reset,
    syncPlayers: function () {
      if (!matchWorld) return;
      const holder = matchWorld.container.querySelector('.orb-player-marker.is-holder');
      if (holder) setHolder(holder.dataset.playerId);
    }
  };

  init();
  animate();
  window.addEventListener('resize', () => {
    if (matchWorld) matchWorld.resize();
    if (lobbyWorld) lobbyWorld.resize();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (matchWorld) matchWorld.resize();
    if (lobbyWorld) lobbyWorld.resize();
  });
})();
