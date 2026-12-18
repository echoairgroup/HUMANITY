'use strict';

(() => {
  const WORLD_DATA_URL = './world-countries.geojson';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  let worldDataPromise = null;
  let projectionPromise = null;
  let globeIndex = 0;

  function loadWorldData() {
    if (!worldDataPromise) {
      worldDataPromise = fetch(WORLD_DATA_URL, { cache: 'force-cache' })
        .then(response => {
          if (!response.ok) throw new Error('World country data returned HTTP ' + response.status);
          return response.json();
        })
        .then(data => {
          if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
            throw new Error('World country data is not a GeoJSON feature collection.');
          }
          const features = data.features.filter(feature =>
            feature && feature.geometry &&
            ['Polygon', 'MultiPolygon'].includes(feature.geometry.type)
          );
          if (features.length < 150) throw new Error('World country data is incomplete.');
          return { type: 'FeatureCollection', features };
        })
        .catch(error => {
          worldDataPromise = null;
          throw error;
        });
    }
    return worldDataPromise;
  }

  function loadProjectionLibrary() {
    if (window.d3 && typeof window.d3.geoOrthographic === 'function') {
      return Promise.resolve(window.d3);
    }
    if (projectionPromise) return projectionPromise;

    projectionPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js';
      script.async = true;
      script.onload = () => {
        if (window.d3 && typeof window.d3.geoOrthographic === 'function') resolve(window.d3);
        else reject(new Error('The geographic projection library did not initialise.'));
      };
      script.onerror = () => reject(new Error('The geographic projection library could not be downloaded.'));
      document.head.appendChild(script);
    }).catch(error => {
      projectionPromise = null;
      throw error;
    });

    return projectionPromise;
  }

  async function renderVisibleGlobes(containers) {
    const pending = containers.filter(container =>
      container && container.isConnected &&
      container.dataset.globeReady !== 'true' &&
      container.dataset.globeLoading !== 'true'
    );
    if (!pending.length) return;
    pending.forEach(container => { container.dataset.globeLoading = 'true'; });

    try {
      const [, collection] = await Promise.all([loadProjectionLibrary(), loadWorldData()]);
      pending.forEach(container => {
        if (!container.isConnected) return;
        try {
          globeIndex += 1;
          renderEarth(container, collection, globeIndex);
        } catch (error) {
          container.dataset.globeError = 'true';
          container.textContent = 'Earth map unavailable';
          console.error('HUMANITY could not render an Earth globe:', error);
        } finally {
          delete container.dataset.globeLoading;
        }
      });
      if (document.querySelector('[data-globe-ready="true"]')) {
        document.documentElement.dataset.earthGlobesReady = 'true';
      }
    } catch (error) {
      pending.forEach(container => {
        container.dataset.globeError = 'true';
        delete container.dataset.globeLoading;
        container.textContent = 'Earth map unavailable';
      });
      console.error('HUMANITY could not load the real Earth map:', error);
    }
  }

  function svgElement(name, attributes) {
    const element = document.createElementNS(SVG_NS, name);
    Object.entries(attributes || {}).forEach(([key, value]) => {
      element.setAttribute(key, String(value));
    });
    return element;
  }

  function renderEarth(container, collection, index) {
    if (!window.d3 || typeof window.d3.geoOrthographic !== 'function' ||
        typeof window.d3.geoPath !== 'function' || typeof window.d3.geoGraticule !== 'function') {
      throw new Error('The geographic projection library is unavailable.');
    }

    const id = 'humanity-earth-' + index;
    const size = 200;
    const center = size / 2;
    const projection = window.d3.geoOrthographic()
      .rotate([-18 - (index * 58), -14 + ((index % 2) * 8), 0])
      .clipAngle(90)
      .precision(0.25)
      .scale(92)
      .translate([center, center]);
    const path = window.d3.geoPath(projection);

    const svg = svgElement('svg', {
      viewBox: '0 0 200 200',
      role: 'presentation',
      focusable: 'false',
      'aria-hidden': 'true'
    });

    const defs = svgElement('defs');
    const clip = svgElement('clipPath', { id: id + '-clip' });
    clip.appendChild(svgElement('circle', { cx: center, cy: center, r: 92 }));
    defs.appendChild(clip);

    const water = svgElement('radialGradient', {
      id: id + '-water',
      cx: '32%',
      cy: '25%',
      r: '78%'
    });
    water.appendChild(svgElement('stop', { offset: '0%', 'stop-color': '#2b8194' }));
    water.appendChild(svgElement('stop', { offset: '58%', 'stop-color': '#15536d' }));
    water.appendChild(svgElement('stop', { offset: '100%', 'stop-color': '#092d49' }));
    defs.appendChild(water);

    const light = svgElement('radialGradient', {
      id: id + '-light',
      cx: '30%',
      cy: '23%',
      r: '82%'
    });
    light.appendChild(svgElement('stop', { offset: '0%', 'stop-color': '#ffffff', 'stop-opacity': '.31' }));
    light.appendChild(svgElement('stop', { offset: '55%', 'stop-color': '#ffffff', 'stop-opacity': '.035' }));
    light.appendChild(svgElement('stop', { offset: '100%', 'stop-color': '#020b19', 'stop-opacity': '.42' }));
    defs.appendChild(light);

    svg.appendChild(defs);

    svg.appendChild(svgElement('circle', {
      cx: center, cy: center, r: 92, fill: 'url(#' + id + '-water)'
    }));

    const map = svgElement('g', { 'clip-path': 'url(#' + id + '-clip)' });
    const graticule = path(window.d3.geoGraticule().step([30, 30])());
    if (graticule) {
      map.appendChild(svgElement('path', {
        d: graticule,
        fill: 'none',
        stroke: '#d4e9ed',
        'stroke-opacity': '.18',
        'stroke-width': '.55'
      }));
    }

    const countries = svgElement('g', { class: 'earth-countries' });
    const terrainFill = '#82a27c';
    collection.features.forEach((feature, featureIndex) => {
      const d = path(feature);
      if (!d) return;
      countries.appendChild(svgElement('path', {
        d,
        fill: terrainFill,
        stroke: '#c4e0d0',
        'stroke-opacity': '.72',
        'stroke-width': '.48',
        'stroke-linejoin': 'round',
        'fill-rule': 'evenodd',
        'vector-effect': 'non-scaling-stroke'
      }));
    });
    map.appendChild(countries);
    svg.appendChild(map);

    svg.appendChild(svgElement('circle', {
      cx: center, cy: center, r: 92,
      fill: 'url(#' + id + '-light)',
      stroke: '#d4e7da',
      'stroke-opacity': '.52',
      'stroke-width': '.9'
    }));

    container.replaceChildren(svg);
    container.dataset.globeReady = 'true';
    container.dataset.globeSource = 'Natural Earth country boundaries';
    container.removeAttribute('data-globe-error');
    container.setAttribute('aria-label', 'Earth globe with real country borders and coastlines');
  }

  function initialise() {
    const globes = Array.from(document.querySelectorAll('[data-earth-globe]'));
    if (!globes.length) return;

    if (!('IntersectionObserver' in window)) {
      renderVisibleGlobes(globes);
      return;
    }

    const observer = new IntersectionObserver(entries => {
      const visible = entries
        .filter(entry => entry.isIntersecting)
        .map(entry => entry.target);
      if (!visible.length) return;
      visible.forEach(container => observer.unobserve(container));
      renderVisibleGlobes(visible);
    }, { rootMargin: '320px 0px', threshold: 0.01 });

    globes.forEach(container => observer.observe(container));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialise, { once: true });
  } else {
    initialise();
  }
})();
