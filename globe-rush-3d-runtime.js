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
  let lobbyPreviewWorld = null;

  function makeSeededRandom(seed) {
    let value = seed >>> 0;
    return function () {
      value = (value * 1664525 + 1013904223) >>> 0;
      return value / 4294967296;
    };
  }

  function makeWorldTexture() {
    if (texturePromise) return texturePromise;
    texturePromise = fetch('./world-countries.geojson', { cache: 'force-cache' })
      .then(response => {
        if (!response.ok) throw new Error('Country geometry unavailable');
        return response.json();
      })
      .then(geo => {
        const width = 2048;
        const height = 1024;
        const features = Array.isArray(geo.features) ? geo.features : [];
        const random = makeSeededRandom(82741);

        function createCanvas() {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          return canvas;
        }

        function eachPolygon(geometry, callback) {
          if (!geometry || !geometry.coordinates) return;
          if (geometry.type === 'Polygon') callback(geometry.coordinates);
          else if (geometry.type === 'MultiPolygon') geometry.coordinates.forEach(callback);
        }

        function drawPolygon(context, polygon, fill, stroke, lineWidth) {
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
              const x = ((longitude + 180) / 360) * width;
              const y = ((90 - Math.max(-90, Math.min(90, latitude))) / 180) * height;
              if (index && previousX !== null && Math.abs(x - previousX) > width * 0.5) {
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
          if (stroke) {
            context.strokeStyle = stroke;
            context.lineWidth = lineWidth || 1;
            context.lineJoin = 'round';
            context.stroke();
          }
        }

        function averageAbsoluteLatitude(coordinates) {
          let total = 0;
          let count = 0;
          function visit(value) {
            if (!Array.isArray(value)) return;
            if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
              total += Math.abs(value[1]);
              count += 1;
              return;
            }
            value.forEach(visit);
          }
          visit(coordinates);
          return count ? total / count : 35;
        }

        // Ocean colour is a blue bathymetric gradient, rather than a flat fill.
        const surfaceCanvas = createCanvas();
        const surfaceContext = surfaceCanvas.getContext('2d', { alpha: false });
        if (!surfaceContext) throw new Error('Earth surface canvas unavailable');
        const ocean = surfaceContext.createLinearGradient(0, 0, 0, height);
        ocean.addColorStop(0, '#123e61');
        ocean.addColorStop(0.28, '#0b4a70');
        ocean.addColorStop(0.58, '#075078');
        ocean.addColorStop(1, '#082b50');
        surfaceContext.fillStyle = ocean;
        surfaceContext.fillRect(0, 0, width, height);

        // The real GeoJSON coastlines are the land source. Latitude-aware colours
        // add believable vegetation, dry regions and polar terrain.
        const landPalette = {
          tropical: ['#4f8956', '#67965d', '#789b61', '#568c62', '#8a9e68'],
          temperate: ['#6b9569', '#829d70', '#9ca77a', '#72966e', '#a8a47a'],
          arid: ['#b2a079', '#c2aa7e', '#9d9a70', '#b0aa83'],
          polar: ['#aebdb7', '#c0c6be', '#a0b0ad']
        };
        const bumpCanvas = createCanvas();
        const bumpContext = bumpCanvas.getContext('2d', { willReadFrequently: true });
        if (!bumpContext) throw new Error('Earth relief canvas unavailable');
        bumpContext.fillStyle = '#091b2b';
        bumpContext.fillRect(0, 0, width, height);

        features.forEach((feature, index) => {
          const geometry = feature && feature.geometry;
          if (!geometry || !geometry.coordinates) return;
          const latitude = averageAbsoluteLatitude(geometry.coordinates);
          const palette = latitude > 66 ? landPalette.polar :
            latitude < 18 ? landPalette.tropical :
              latitude < 42 ? landPalette.temperate : landPalette.arid;
          const fill = latitude > 66 ? '#b7c1b6' :
            latitude < 18 ? '#67966a' :
              latitude < 42 ? '#829d76' : '#b5a47f';
          eachPolygon(geometry, polygon => {
            drawPolygon(surfaceContext, polygon, fill, 'rgba(191, 224, 207, .52)', 1.05);
            drawPolygon(bumpContext, polygon, '#929b8c', null, 0);
          });
        });

        // Turn the country mask into a subtle relief map for the Three.js material.
        const bumpPixels = bumpContext.getImageData(0, 0, width, height);
        const bumpData = bumpPixels.data;
        for (let index = 0; index < bumpData.length; index += 4) {
          const isLand = bumpData[index] > 35;
          const elevation = isLand ? 137 : 16;
          bumpData[index] = elevation;
          bumpData[index + 1] = elevation;
          bumpData[index + 2] = elevation;
          bumpData[index + 3] = 255;
        }
        bumpContext.putImageData(bumpPixels, 0, 0);

        // A transparent cloud map creates a second, independently moving shell.
        const cloudCanvas = createCanvas();
        const cloudContext = cloudCanvas.getContext('2d');
        if (!cloudContext) throw new Error('Earth cloud canvas unavailable');
        cloudContext.lineCap = 'round';
        for (let index = 0; index < 210; index += 1) {
          const startX = random() * width;
          const startY = 90 + random() * (height - 180);
          const length = 65 + random() * 330;
          const drift = (random() - 0.5) * 34;
          cloudContext.beginPath();
          cloudContext.moveTo(startX, startY);
          cloudContext.bezierCurveTo(
            startX + length * 0.25, startY + drift,
            startX + length * 0.68, startY - drift * 0.8,
            startX + length, startY + drift * 0.25
          );
          cloudContext.strokeStyle = 'rgba(239, 248, 255, ' + (0.055 + random() * 0.13).toFixed(3) + ')';
          cloudContext.lineWidth = 1.5 + random() * 5.5;
          cloudContext.filter = index % 3 === 0 ? 'blur(2px)' : 'blur(.8px)';
          cloudContext.stroke();
        }
        cloudContext.filter = 'none';

        function makeTexture(canvas, colourTexture) {
          const texture = new THREE.CanvasTexture(canvas);
          if (colourTexture) texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 4;
          texture.needsUpdate = true;
          return texture;
        }

        return {
          surface: makeTexture(surfaceCanvas, true),
          bump: makeTexture(bumpCanvas, false),
          clouds: makeTexture(cloudCanvas, true)
        };
      })
      .catch(error => {
        console.warn('HUMANITY 3D globe is using its visual fallback:', error.message);
        return null;
      });
    return texturePromise;
  }

  function makeMoonTextures() {
    const width = 2048;
    const height = 1024;
    const surfaceCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    surfaceCanvas.width = bumpCanvas.width = width;
    surfaceCanvas.height = bumpCanvas.height = height;
    const surface = surfaceCanvas.getContext('2d', { alpha: false });
    const bump = bumpCanvas.getContext('2d', { alpha: false });
    if (!surface || !bump) return Promise.resolve(null);

    const random = makeSeededRandom(442019);
    const base = surface.createLinearGradient(0, 0, width, height);
    base.addColorStop(0, '#b8b9b8');
    base.addColorStop(0.35, '#999b9b');
    base.addColorStop(0.72, '#777a7b');
    base.addColorStop(1, '#5e6265');
    surface.fillStyle = base;
    surface.fillRect(0, 0, width, height);
    bump.fillStyle = '#808080';
    bump.fillRect(0, 0, width, height);

    // Large, soft lunar maria give the Moon broad natural colour variation without grain.
    const maria = [
      [0.18, 0.34, 0.12, 0.13], [0.31, 0.58, 0.1, 0.08],
      [0.48, 0.39, 0.15, 0.1], [0.66, 0.58, 0.12, 0.12],
      [0.82, 0.33, 0.09, 0.11], [0.91, 0.7, 0.1, 0.1],
      [0.06, 0.77, 0.08, 0.1]
    ];
    maria.forEach(([px, py, rx, ry]) => {
      const x = px * width;
      const y = py * height;
      const radius = Math.max(rx * width, ry * height);
      const gradient = surface.createRadialGradient(x, y, radius * 0.08, x, y, radius);
      gradient.addColorStop(0, 'rgba(57,60,63,.32)');
      gradient.addColorStop(0.62, 'rgba(72,75,78,.2)');
      gradient.addColorStop(1, 'rgba(72,75,78,0)');
      surface.save();
      surface.translate(x, y);
      surface.scale(rx * width / radius, ry * height / radius);
      surface.fillStyle = gradient;
      surface.beginPath();
      surface.arc(0, 0, radius, 0, Math.PI * 2);
      surface.fill();
      surface.restore();
      const relief = bump.createRadialGradient(x, y, radius * 0.08, x, y, radius);
      relief.addColorStop(0, 'rgba(67,67,67,.2)');
      relief.addColorStop(1, 'rgba(128,128,128,0)');
      bump.save();
      bump.translate(x, y);
      bump.scale(rx * width / radius, ry * height / radius);
      bump.fillStyle = relief;
      bump.beginPath();
      bump.arc(0, 0, radius, 0, Math.PI * 2);
      bump.fill();
      bump.restore();
    });

    function drawCrater(x, y, radius, strength) {
      const edgeX = x - radius * 0.23;
      const edgeY = y - radius * 0.28;
      const shade = surface.createRadialGradient(edgeX, edgeY, radius * 0.08, x, y, radius);
      shade.addColorStop(0, 'rgba(46,49,52,' + (0.32 * strength).toFixed(3) + ')');
      shade.addColorStop(0.62, 'rgba(64,67,70,' + (0.22 * strength).toFixed(3) + ')');
      shade.addColorStop(0.83, 'rgba(205,208,208,' + (0.2 * strength).toFixed(3) + ')');
      shade.addColorStop(0.94, 'rgba(225,227,225,' + (0.15 * strength).toFixed(3) + ')');
      shade.addColorStop(1, 'rgba(49,52,55,0)');
      surface.fillStyle = shade;
      surface.beginPath();
      surface.arc(x, y, radius, 0, Math.PI * 2);
      surface.fill();

      const relief = bump.createRadialGradient(edgeX, edgeY, radius * 0.04, x, y, radius);
      relief.addColorStop(0, '#5a5a5a');
      relief.addColorStop(0.68, '#727272');
      relief.addColorStop(0.83, '#c2c2c2');
      relief.addColorStop(0.94, '#d0d0d0');
      relief.addColorStop(1, '#808080');
      bump.fillStyle = relief;
      bump.beginPath();
      bump.arc(x, y, radius, 0, Math.PI * 2);
      bump.fill();
    }

    // Distinct craters are deliberately broad and blended rather than speckled.
    for (let index = 0; index < 68; index += 1) {
      const radius = index < 18 ? 25 + random() * 43 : 13 + random() * 24;
      const x = random() * width;
      const y = 55 + random() * (height - 110);
      drawCrater(x, y, radius, 0.65 + random() * 0.35);
    }
    for (let index = 0; index < 9; index += 1) {
      const radius = 70 + random() * 35;
      drawCrater(random() * width, 80 + random() * (height - 160), radius, 0.8);
    }

    // A restrained angry expression is etched into the near side of the Moon.
    // It keeps the familiar game character readable without covering its craters.
    const faceX = width * 0.25;
    const faceY = height * 0.5;
    surface.save();
    surface.lineCap = 'round';
    surface.lineJoin = 'round';
    surface.strokeStyle = 'rgba(46,48,50,.78)';
    surface.lineWidth = 24;
    surface.beginPath();
    surface.moveTo(faceX - 185, faceY - 72);
    surface.lineTo(faceX - 95, faceY - 105);
    surface.moveTo(faceX + 185, faceY - 72);
    surface.lineTo(faceX + 95, faceY - 105);
    surface.stroke();

    surface.fillStyle = 'rgba(40,43,46,.78)';
    surface.beginPath();
    surface.ellipse(faceX - 126, faceY - 36, 34, 22, -0.18, 0, Math.PI * 2);
    surface.ellipse(faceX + 126, faceY - 36, 34, 22, 0.18, 0, Math.PI * 2);
    surface.fill();

    surface.fillStyle = 'rgba(224,226,223,.68)';
    surface.beginPath();
    surface.ellipse(faceX - 133, faceY - 43, 7, 5, 0, 0, Math.PI * 2);
    surface.ellipse(faceX + 119, faceY - 43, 7, 5, 0, 0, Math.PI * 2);
    surface.fill();

    surface.strokeStyle = 'rgba(43,45,47,.75)';
    surface.lineWidth = 19;
    surface.beginPath();
    surface.moveTo(faceX - 76, faceY + 105);
    surface.quadraticCurveTo(faceX, faceY + 62, faceX + 76, faceY + 105);
    surface.stroke();
    surface.restore();

    const surfaceTexture = new THREE.CanvasTexture(surfaceCanvas);
    surfaceTexture.colorSpace = THREE.SRGBColorSpace;
    surfaceTexture.anisotropy = 4;
    const bumpTexture = new THREE.CanvasTexture(bumpCanvas);
    bumpTexture.anisotropy = 4;
    surfaceTexture.needsUpdate = true;
    bumpTexture.needsUpdate = true;
    return Promise.resolve({ surface: surfaceTexture, bump: bumpTexture });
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


  function makePreviewPlanetTexture(kind) {
    const width = 768;
    const height = 384;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;

    const palettes = {
      mercury: ['#c5c1b6', '#85817b', '#a8a397', '#5b6065'],
      mars: ['#e58e68', '#a84e3e', '#c86b4e', '#6f3030'],
      jupiter: ['#d3b18a', '#8d6652', '#eed0a6', '#a47a5f'],
      saturn: ['#d9c39b', '#a88d69', '#e7d4ae', '#927858']
    };
    const colors = palettes[kind] || palettes.mars;
    const base = context.createLinearGradient(0, 0, width, height);
    base.addColorStop(0, colors[0]);
    base.addColorStop(.46, colors[1]);
    base.addColorStop(1, colors[3]);
    context.fillStyle = base;
    context.fillRect(0, 0, width, height);

    if (kind === 'jupiter' || kind === 'saturn') {
      const bandColors = kind === 'jupiter'
        ? ['#d9b894','#ad8065','#f0d7b4','#8d6654','#c69b78','#e6c6a1','#9d735d']
        : ['#ead9b5','#b89c75','#d8c29b','#9e886e','#e6d1a9','#c5ad84'];
      const bandHeight = height / bandColors.length;
      bandColors.forEach((color, index) => {
        const y = index * bandHeight;
        const wave = 7 + index * 1.7;
        context.fillStyle = color;
        context.beginPath();
        context.moveTo(0, y);
        for (let x = 0; x <= width; x += 32) context.lineTo(x, y + Math.sin(x / 82 + index * .8) * wave);
        for (let x = width; x >= 0; x -= 32) context.lineTo(x, y + bandHeight + Math.sin(x / 95 + index) * wave);
        context.closePath();
        context.fill();
      });
      if (kind === 'jupiter') {
        const spot = context.createRadialGradient(width * .69, height * .59, 3, width * .69, height * .59, 33);
        spot.addColorStop(0, 'rgba(126,57,38,.78)');
        spot.addColorStop(.72, 'rgba(170,88,57,.56)');
        spot.addColorStop(1, 'rgba(170,88,57,0)');
        context.fillStyle = spot;
        context.beginPath();
        context.ellipse(width * .69, height * .59, 55, 22, -.08, 0, Math.PI * 2);
        context.fill();
      }
    } else {
      let seed = kind === 'mercury' ? 7719 : 3941;
      const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (let index = 0; index < 58; index += 1) {
        const x = random() * width;
        const y = 12 + random() * (height - 24);
        const radius = 4 + random() * (kind === 'mercury' ? 23 : 15);
        const crater = context.createRadialGradient(x - radius * .25, y - radius * .3, 1, x, y, radius);
        crater.addColorStop(0, 'rgba(42,34,32,.26)');
        crater.addColorStop(.65, 'rgba(60,43,37,.2)');
        crater.addColorStop(.84, 'rgba(238,188,147,.18)');
        crater.addColorStop(1, 'rgba(44,34,33,0)');
        context.fillStyle = crater;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
      }
      if (kind === 'mars') {
        for (let index = 0; index < 32; index += 1) {
          const x = random() * width;
          const y = random() * height;
          const radius = 10 + random() * 40;
          const stain = context.createRadialGradient(x, y, 0, x, y, radius);
          stain.addColorStop(0, 'rgba(90,35,29,.18)');
          stain.addColorStop(1, 'rgba(90,35,29,0)');
          context.fillStyle = stain;
          context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
        }
      }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  }

  function addPreviewOrbit(world, radius, color, tilt) {
    const orbit = new THREE.Mesh(
      new THREE.TorusGeometry(radius, .006, 5, 192),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .31, depthWrite: false })
    );
    orbit.rotation.x = Math.PI * .5 + tilt;
    orbit.rotation.y = tilt * .6;
    world.scene.add(orbit);
    return orbit;
  }

  function createLobbyPreview(world) {
    if (!world) return;
    const orbitGroup = new THREE.Group();
    orbitGroup.rotation.x = .18;
    orbitGroup.rotation.z = -.12;
    world.scene.add(orbitGroup);
    const specs = [
      { kind: 'mercury', radius: .15, distance: 1.88, angle: .48, speed: .0018 },
      { kind: 'mars', radius: .19, distance: 2.14, angle: 2.58, speed: -.00135 },
      { kind: 'jupiter', radius: .25, distance: 2.5, angle: 4.18, speed: .00092 },
      { kind: 'saturn', radius: .235, distance: 2.3, angle: 5.55, speed: -.0011 }
    ];
    const planets = [];
    specs.forEach((spec) => {
      const pivot = new THREE.Group();
      pivot.rotation.z = spec.angle;
      const texture = makePreviewPlanetTexture(spec.kind);
      const globe = new THREE.Mesh(
        new THREE.SphereGeometry(spec.radius, 52, 40),
        new THREE.MeshStandardMaterial({ color: 0xffffff, map: texture, roughness: .91, metalness: .015 })
      );
      globe.position.set(spec.distance, 0, 0);
      globe.rotation.z = spec.kind === 'saturn' ? .24 : 0;
      pivot.add(globe);

      if (spec.kind === 'saturn') {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(spec.radius * 1.18, spec.radius * 1.78, 96),
          new THREE.MeshStandardMaterial({
            color: 0xd7c49f, roughness: 1, metalness: 0, transparent: true,
            opacity: .82, side: THREE.DoubleSide
          })
        );
        ring.rotation.x = Math.PI * .5;
        ring.rotation.y = .16;
        globe.add(ring);
      }

      orbitGroup.add(pivot);
      planets.push({ pivot, globe, speed: spec.speed });
    });

    const satelliteOrbit = new THREE.Group();
    satelliteOrbit.rotation.x = .72;
    satelliteOrbit.rotation.y = -.24;
    const satellite = new THREE.Group();
    satellite.add(new THREE.Mesh(
      new THREE.BoxGeometry(.115, .085, .16),
      new THREE.MeshStandardMaterial({ color: 0xb9cbd7, metalness: .72, roughness: .34 })
    ));
    const panelMaterial = new THREE.MeshStandardMaterial({ color: 0x397aa3, metalness: .46, roughness: .4 });
    [-1, 1].forEach((side) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(.28, .012, .15), panelMaterial);
      panel.position.x = side * .22;
      satellite.add(panel);
    });
    satellite.position.set(1.2, .5, .5);
    satelliteOrbit.add(satellite);
    world.scene.add(satelliteOrbit);

    const stationRing = addPreviewOrbit(world, 2.75, 0x79dff2, .16);
    const distantRing = addPreviewOrbit(world, 3.05, 0xe6b77d, .62);
    world.preview = { orbitGroup, planets, satelliteOrbit, satellite, stationRing, distantRing };
  }

  function buildEarth(scene, textures, radius) {
    const group = new THREE.Group();
    const geometry = new THREE.SphereGeometry(radius, 96, 72);
    const surfaceTexture = textures && textures.surface ? textures.surface : null;
    const reliefTexture = textures && textures.bump ? textures.bump : null;
    const cloudTexture = textures && textures.clouds ? textures.clouds : null;
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: surfaceTexture,
      bumpMap: reliefTexture,
      bumpScale: 0.032,
      roughness: 0.86,
      metalness: 0.018
    });
    const globe = new THREE.Mesh(geometry, material);
    group.add(globe);

    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.014, 80, 60),
      new THREE.MeshStandardMaterial({
        map: cloudTexture,
        transparent: true,
        opacity: 0.42,
        alphaTest: 0.01,
        depthWrite: false,
        roughness: 1,
        metalness: 0
      })
    );
    clouds.renderOrder = 2;
    group.add(clouds);

    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.045, 64, 48),
      new THREE.MeshBasicMaterial({
        color: 0x62c8fa,
        transparent: true,
        opacity: 0.19,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    group.add(atmosphere);

    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.11, 48, 36),
      new THREE.MeshBasicMaterial({ color: 0x2c8ce4, transparent: true, opacity: 0.055, side: THREE.BackSide, depthWrite: false })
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
    return { group, globe, clouds, atmosphere, ringA, ringB };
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

    const ambient = new THREE.AmbientLight(0x8db8db, 0.92);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.15);
    keyLight.position.set(-4.5, 5, 7);
    const rimLight = new THREE.PointLight(0x3aa9f4, 1.75, 20);
    rimLight.position.set(4, -2, 4);
    scene.add(ambient, keyLight, rimLight);

    const earth = buildEarth(scene, texture, options.radius);
    const stars = options.stars ? addStars(scene, options.stars) : null;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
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

  function createMatchOrb(world, textures) {
    const group = new THREE.Group();
    const surfaceTexture = textures && textures.surface ? textures.surface : null;
    const reliefTexture = textures && textures.bump ? textures.bump : null;
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 80, 60),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: surfaceTexture,
        bumpMap: reliefTexture,
        bumpScale: 0.046,
        emissive: 0x17191c,
        emissiveIntensity: 0.035,
        metalness: 0,
        roughness: 0.97
      })
    );
    group.add(core);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.455, 56, 42),
      new THREE.MeshBasicMaterial({
        color: 0xb7c0cf,
        transparent: true,
        opacity: 0.1,
        side: THREE.BackSide,
        depthWrite: false
      })
    );
    group.add(halo);
    world.scene.add(group);
    return { group, core, clouds: null, atmosphere: null, halo, ring: null, kind: 'moon' };
  }

  function init() {
    const matchContainer = document.getElementById('orb-stage');
    const lobbyContainer = document.querySelector('#party-room .planet-earth-wrap');
    const previewContainer = document.querySelector('#view-party .centre-earth');
    if (!matchContainer && !lobbyContainer && !previewContainer) return;

    Promise.all([makeWorldTexture(), makeMoonTextures()]).then(([earthTexture, moonTextures]) => {
      if (!earthTexture) return;
      if (matchContainer && !matchWorld && moonTextures) {
        matchWorld = buildWorld(matchContainer, { fov: 40, distance: 9.1, radius: 1.12, stars: 420 }, earthTexture);
        if (matchWorld) {
          matchWorld.orb = createMatchOrb(matchWorld, moonTextures);
          matchWorld.flight = null;
          matchWorld.pressure = 0;
          window.HumanityGlobeRush3D.syncPlayers();
        }
      }
      if (lobbyContainer && !lobbyWorld) {
        lobbyWorld = buildWorld(lobbyContainer, { fov: 39, distance: 5.2, radius: 1.55, stars: 0 }, earthTexture);
      }
      if (previewContainer && !lobbyPreviewWorld) {
        lobbyPreviewWorld = buildWorld(previewContainer, { fov: 40, distance: 6.35, radius: 1.22, stars: 520 }, earthTexture);
        if (lobbyPreviewWorld) createLobbyPreview(lobbyPreviewWorld);
      }
    }).catch(error => console.warn('HUMANITY 3D world could not initialise:', error.message));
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
    const color = new THREE.Color(0xb9c2d0).lerp(new THREE.Color(0xff986f), matchWorld.pressure);
    matchWorld.orb.core.material.color.setHex(0xffffff);
    matchWorld.orb.core.material.emissive.copy(color);
    matchWorld.orb.core.material.emissiveIntensity = 0.025 + matchWorld.pressure * 0.2;
    matchWorld.orb.halo.material.color.copy(color);
    matchWorld.orb.halo.material.opacity = 0.08 + matchWorld.pressure * 0.18;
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
    const material = new THREE.PointsMaterial({ color: 0xd6d9df, size: 0.075, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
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

    [matchWorld, lobbyWorld, lobbyPreviewWorld].forEach((world, index) => {
      if (!world || world.disposed || document.hidden || !world.container.getBoundingClientRect().width) return;
      world.resize();
      if (!still) {
        world.earth.globe.rotation.y += index === 0 ? 0.0009 : 0.0016;
        if (world.earth.clouds) world.earth.clouds.rotation.y += index === 0 ? 0.0013 : 0.0021;
        world.earth.group.rotation.z = Math.sin(now * 0.00018) * 0.025;
        if (world.earth.ringA) world.earth.ringA.rotation.z += 0.00035;
        if (world.earth.ringB) world.earth.ringB.rotation.z -= 0.00022;
        if (world.stars) world.stars.rotation.y += 0.00004;
        if (world === lobbyPreviewWorld && world.preview) {
          world.preview.orbitGroup.rotation.y += 0.00075;
          world.preview.satelliteOrbit.rotation.z += 0.0016;
          world.preview.planets.forEach((planet) => {
            planet.pivot.rotation.z += planet.speed;
            planet.globe.rotation.y += 0.003;
          });
          world.preview.stationRing.rotation.z += 0.00018;
          world.preview.distantRing.rotation.z -= 0.00012;
        }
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
          orb.group.rotation.y += still ? 0 : 0.003;
          orb.group.scale.setScalar(1 + Math.sin(progress * Math.PI) * 0.2);
          if (progress >= 1) world.flight = null;
        } else if (orb.group.visible) {
          const pulse = still ? 1 : 1 + Math.sin(now * (0.003 + world.pressure * 0.004)) * (0.025 + world.pressure * 0.085);
          orb.group.scale.setScalar(pulse);
          if (!still) {
            orb.group.rotation.y += 0.0007;
          }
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
    },
    getDiagnostics: function () {
      const earthMaterial = matchWorld && matchWorld.earth && matchWorld.earth.globe.material;
      const orb = matchWorld && matchWorld.orb;
      return {
        orbKind: orb ? orb.kind : null,
        matchEarthTexture: Boolean(earthMaterial && earthMaterial.map),
        matchEarthRelief: Boolean(earthMaterial && earthMaterial.bumpMap),
        matchEarthClouds: Boolean(matchWorld && matchWorld.earth && matchWorld.earth.clouds && matchWorld.earth.clouds.material.map),
        lobbyPreviewEarthTexture: Boolean(lobbyPreviewWorld && lobbyPreviewWorld.earth && lobbyPreviewWorld.earth.globe.material.map),
        lobbyPreviewPlanetCount: lobbyPreviewWorld && lobbyPreviewWorld.preview ? lobbyPreviewWorld.preview.planets.length : 0,
        lobbyPreviewSatellite: Boolean(lobbyPreviewWorld && lobbyPreviewWorld.preview && lobbyPreviewWorld.preview.satellite),
        orbMoonTexture: Boolean(orb && orb.kind === 'moon' && orb.core.material.map),
        orbCraterRelief: Boolean(orb && orb.kind === 'moon' && orb.core.material.bumpMap),
        orbClouds: false
      };
    }
  };

  init();
  animate();
  window.addEventListener('resize', () => {
    if (matchWorld) matchWorld.resize();
    if (lobbyWorld) lobbyWorld.resize();
    if (lobbyPreviewWorld) lobbyPreviewWorld.resize();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (matchWorld) matchWorld.resize();
    if (lobbyWorld) lobbyWorld.resize();
    if (lobbyPreviewWorld) lobbyPreviewWorld.resize();
  });
})();
