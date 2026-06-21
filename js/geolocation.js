/* ============================================
   LAKbayGAbayPh — Live Location Module
   Free, no API key: browser Geolocation API +
   the Leaflet map / province polygons app.js already loads.
   ============================================ */
(function () {
    'use strict';

    let watchId = null;
    let userMarker = null;
    let accuracyCircle = null;
    let pulseHighlightTimer = null;
    let mapReady = false;

    function getMap() {
        return window.LAKbay && window.LAKbay.leafletMap;
    }

    function getProvinceGroups() {
        return (window.LAKbay && window.LAKbay.provinceGroups) || {};
    }

    /* ---------- Point-in-polygon (ray casting), GeoJSON [lng, lat] ---------- */
    function pointInRing(lng, lat, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i][0], yi = ring[i][1];
            const xj = ring[j][0], yj = ring[j][1];
            const intersects = ((yi > lat) !== (yj > lat)) &&
                (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi);
            if (intersects) inside = !inside;
        }
        return inside;
    }

    function pointInGeometry(lng, lat, geometry) {
        if (!geometry) return false;
        if (geometry.type === 'Polygon') {
            // First ring = outer boundary; remaining rings = holes.
            const [outer, ...holes] = geometry.coordinates;
            if (!pointInRing(lng, lat, outer)) return false;
            return !holes.some(hole => pointInRing(lng, lat, hole));
        }
        if (geometry.type === 'MultiPolygon') {
            return geometry.coordinates.some(polygon => {
                const [outer, ...holes] = polygon;
                if (!pointInRing(lng, lat, outer)) return false;
                return !holes.some(hole => pointInRing(lng, lat, hole));
            });
        }
        return false;
    }

    // Returns the specific map layer (polygon) the point falls inside, so the
    // caller can read both its province (`_provinceName`) and the original
    // GeoJSON feature name (`_rawName`) — which, for NCR, is the city.
    function findLayerAt(lat, lng) {
        const groups = getProvinceGroups();
        for (const provinceName of Object.keys(groups)) {
            const layers = groups[provinceName];
            for (const layer of layers) {
                const feature = layer.feature;
                if (feature && pointInGeometry(lng, lat, feature.geometry)) {
                    return layer;
                }
            }
        }
        return null;
    }

    // Builds the human-readable "where am I" label. Provinces show the province
    // name; Metro Manila shows the city/municipality instead (e.g. the polygons
    // under "Metro Manila" carry their city name in `_rawName`).
    // `approx` is true when we snapped to the nearest polygon because the exact
    // point fell outside every province (e.g. Manila Bay reclamation areas).
    function describeLocation(layer, approx) {
        if (!layer) return null;
        const province = layer._provinceName;
        const city = layer._rawName;
        if (province === 'Metro Manila' && city && city !== province) {
            return { province, label: `${city}, Metro Manila`, isCity: true, approx: !!approx };
        }
        return { province, label: province, isCity: false, approx: !!approx };
    }

    /* ---------- Nearest-polygon fallback (for reclamation/offshore points) ----------
       The province GeoJSON traces the historic coastline, so reclaimed land in
       Manila Bay (Pasay/Parañaque) — and GPS fixes that land a little offshore —
       fall outside every polygon. When strict containment fails, we snap to the
       closest polygon edge within SNAP_METERS and label it as that place. */
    const SNAP_METERS = 4000;

    // Distance (m) from origin to segment AB, all coords already in local meters.
    function segDistToOrigin(ax, ay, bx, by) {
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 ? -((ax * dx + ay * dy) / len2) : 0;
        t = Math.max(0, Math.min(1, t));
        const cx = ax + t * dx, cy = ay + t * dy;
        return Math.hypot(cx, cy);
    }

    // Smallest distance (m) from (lat,lng) to any edge of a Polygon/MultiPolygon.
    function minEdgeDistanceMeters(lat, lng, geometry) {
        if (!geometry) return Infinity;
        const rings = [];
        if (geometry.type === 'Polygon') {
            rings.push.apply(rings, geometry.coordinates);
        } else if (geometry.type === 'MultiPolygon') {
            geometry.coordinates.forEach(poly => rings.push.apply(rings, poly));
        } else {
            return Infinity;
        }

        // Local equirectangular projection in metres, centred on the point.
        const mLng = 111320 * Math.cos(lat * Math.PI / 180);
        const mLat = 110540;
        let min = Infinity;
        for (const ring of rings) {
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const ax = (ring[j][0] - lng) * mLng, ay = (ring[j][1] - lat) * mLat;
                const bx = (ring[i][0] - lng) * mLng, by = (ring[i][1] - lat) * mLat;
                const d = segDistToOrigin(ax, ay, bx, by);
                if (d < min) min = d;
            }
        }
        return min;
    }

    // Cheap bounding-box prune: distance (m) from point to a Leaflet bounds (0 if inside).
    function distanceToBounds(p, bounds) {
        const lat = Math.max(bounds.getSouth(), Math.min(p.lat, bounds.getNorth()));
        const lng = Math.max(bounds.getWest(), Math.min(p.lng, bounds.getEast()));
        return p.distanceTo(L.latLng(lat, lng));
    }

    function nearestLayerWithin(lat, lng, maxMeters) {
        if (typeof L === 'undefined') return null;
        const groups = getProvinceGroups();
        const p = L.latLng(lat, lng);
        let best = null, bestDist = Infinity;

        for (const name of Object.keys(groups)) {
            for (const layer of groups[name]) {
                let bounds;
                try { bounds = layer.getBounds(); } catch (e) { continue; }
                if (!bounds || !bounds.isValid()) continue;
                // Skip far-away provinces before the expensive per-edge scan.
                if (distanceToBounds(p, bounds) > Math.min(maxMeters, bestDist)) continue;

                const d = minEdgeDistanceMeters(lat, lng, layer.feature && layer.feature.geometry);
                if (d < bestDist) { bestDist = d; best = layer; }
            }
        }
        return (best && bestDist <= maxMeters) ? { layer: best, dist: bestDist } : null;
    }

    /* ---------- Temporary highlight (does not touch visited/stayed status) ---------- */
    function flashProvince(provinceName) {
        const groups = getProvinceGroups();
        const layers = groups[provinceName];
        if (!layers) return;

        clearTimeout(pulseHighlightTimer);
        layers.forEach(l => l.setStyle({ weight: 4, color: '#34d399' }));

        pulseHighlightTimer = setTimeout(() => {
            const tc = window.LAKbay.getThemeColors();
            layers.forEach(l => l.setStyle({ weight: 1, color: tc.stroke }));
        }, 2600);
    }

    /* ---------- Marker rendering ---------- */
    function renderPosition(lat, lng, accuracy) {
        const map = getMap();
        if (!map || typeof L === 'undefined') return;

        if (!userMarker) {
            const icon = L.divIcon({
                className: 'lakbay-geo-marker',
                html: '<span class="lakbay-geo-dot"><span class="lakbay-geo-pulse"></span></span>',
                iconSize: [18, 18],
                iconAnchor: [9, 9]
            });
            userMarker = L.marker([lat, lng], { icon, zIndexOffset: 1000 }).addTo(map);
        } else {
            userMarker.setLatLng([lat, lng]);
        }

        if (!accuracyCircle) {
            accuracyCircle = L.circle([lat, lng], {
                radius: accuracy,
                color: '#34d399',
                weight: 1,
                fillColor: '#34d399',
                fillOpacity: 0.12
            }).addTo(map);
        } else {
            accuracyCircle.setLatLng([lat, lng]);
            accuracyCircle.setRadius(accuracy);
        }
    }

    function clearPosition() {
        const map = getMap();
        if (userMarker && map) {
            userMarker.closePopup();
            map.removeLayer(userMarker);
        }
        if (accuracyCircle && map) map.removeLayer(accuracyCircle);
        userMarker = null;
        accuracyCircle = null;
    }

    /* ---------- "You are here" popout ---------- */
    function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, s => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]
        ));
    }

    function buildPopupHtml(place, accuracy) {
        const eyebrow = '<span class="lakbay-geo-popup-eyebrow">📍 You are here now</span>';
        if (!place) {
            return `<div class="lakbay-geo-popup">${eyebrow}` +
                `<span class="lakbay-geo-popup-place">Outside the 82 tracked provinces</span></div>`;
        }
        const base = place.isCity ? 'City · Metro Manila' : 'Province';
        const subText = place.approx ? `${base} · nearest` : base;
        const sub = `<span class="lakbay-geo-popup-sub">${subText}</span>`;
        const acc = (typeof accuracy === 'number' && isFinite(accuracy))
            ? `<span class="lakbay-geo-popup-acc">±${Math.round(accuracy)} m accuracy</span>`
            : '';
        return `<div class="lakbay-geo-popup">${eyebrow}` +
            `<span class="lakbay-geo-popup-place">${escapeHtml(place.label)}</span>` +
            `${sub}${acc}</div>`;
    }

    // Bind/refresh the marker's popup. Opens it on the initial locate; on silent
    // live updates it just refreshes the text without nagging the user.
    function showLocationPopup(place, accuracy, open) {
        if (!userMarker) return;
        const html = buildPopupHtml(place, accuracy);
        if (!userMarker.getPopup()) {
            userMarker.bindPopup(html, {
                className: 'lakbay-geo-popup-wrap',
                closeButton: true,
                autoClose: false,
                closeOnClick: false,
                autoPan: false,
                offset: [0, -8]
            });
        } else {
            userMarker.setPopupContent(html);
        }
        if (open) userMarker.openPopup();
    }

    /* ---------- Reverse geocoding (free, keyless: OpenStreetMap Nominatim) ----------
       Nearest-edge snapping can pick the wrong NCR neighbour for reclamation land
       (e.g. SM MoA / Bay City reads Parañaque when it's really Pasay). When the
       point falls outside every polygon, we ask Nominatim for the true city/region.
       This runs only on an explicit locate (never on silent live updates) and is
       cached by rounded coordinate to respect Nominatim's usage policy. */
    let lastGeocode = { key: null, place: null };

    function isNcrRegion(region) {
        if (!region) return false;
        const r = String(region).toLowerCase();
        return r.includes('metro manila') || r.includes('national capital');
    }

    function matchKnownProvince(name) {
        if (!name) return null;
        const groups = getProvinceGroups();
        if (groups[name]) return name;
        const norm = s => String(s).toLowerCase().replace(/^province of /, '').replace(/[^a-z]/g, '');
        const target = norm(name);
        for (const key of Object.keys(groups)) {
            if (norm(key) === target) return key;
        }
        return null;
    }

    async function reverseGeocodePlace(lat, lng) {
        const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
        if (lastGeocode.key === key) return lastGeocode.place;

        const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2' +
            `&lat=${lat}&lon=${lng}&zoom=14&addressdetails=1&accept-language=en`;
        const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
        if (!res.ok) throw new Error('geocode http ' + res.status);
        const data = await res.json();
        const a = (data && data.address) || {};

        let place = null;
        if (!a.country_code || a.country_code === 'ph') {
            const region = a.region || a.state;
            const city = a.city || a.town || a.municipality || a.city_district || a.village;
            if (isNcrRegion(region) && city) {
                place = { province: 'Metro Manila', label: `${city}, Metro Manila`, isCity: true, approx: false };
            } else {
                const prov = matchKnownProvince(a.province) || matchKnownProvince(a.state) ||
                    matchKnownProvince(a.county) || matchKnownProvince(city);
                if (prov) place = { province: prov, label: prov, isCity: false, approx: false };
            }
        }
        lastGeocode = { key, place };
        return place;
    }

    async function refinePlaceWithGeocode(lat, lng, accuracy, fallbackPlace) {
        let place = null;
        try {
            place = await reverseGeocodePlace(lat, lng);
        } catch (e) {
            console.warn('Reverse geocode failed; using nearest-polygon guess:', e);
        }
        if (!userMarker) return; // tracking was stopped while we waited

        if (place) {
            flashProvince(place.province);
            showLocationPopup(place, accuracy, true);
            window.LAKbay.showToast(`You're currently in ${place.label}`, 'success');
        } else if (fallbackPlace) {
            showLocationPopup(fallbackPlace, accuracy, true);
            window.LAKbay.showToast(`You're near ${fallbackPlace.label}`, 'success');
        } else {
            showLocationPopup(null, accuracy, true);
            window.LAKbay.showToast("Located you, but that's outside the 82 tracked provinces.", 'info');
        }
    }

    /* ---------- Public flow ---------- */
    function handlePosition(position, { silent = false, fly = true } = {}) {
        const { latitude, longitude, accuracy } = position.coords;
        renderPosition(latitude, longitude, accuracy);

        // Exact containment first; if the point is on reclaimed land / just
        // offshore (outside every polygon), snap to the nearest place for now.
        let layer = findLayerAt(latitude, longitude);
        const exact = !!layer;
        if (!layer) {
            const near = nearestLayerWithin(latitude, longitude, SNAP_METERS);
            if (near) layer = near.layer;
        }
        const place = describeLocation(layer, !exact);

        const map = getMap();
        if (map && fly) {
            // Zoom in close enough to clearly "see where I am now" — tighter for
            // dense Metro Manila cities, a bit wider for larger provinces.
            const targetZoom = place && place.province === 'Metro Manila' ? 13 : 11;
            map.flyTo([latitude, longitude], Math.max(map.getZoom(), targetZoom), { duration: 1.2 });
        }

        if (place) flashProvince(place.province);
        showLocationPopup(place, accuracy, !silent);

        if (!silent) {
            if (exact && place) {
                window.LAKbay.showToast(`You're currently in ${place.label}`, 'success');
            } else {
                // Outside the polygons — confirm the real city/province for certainty.
                window.LAKbay.showToast('Pinpointing your exact location…', 'info');
                refinePlaceWithGeocode(latitude, longitude, accuracy, place);
            }
        }
    }

    function handleError(err) {
        let message = 'Could not get your location.';
        if (err.code === err.PERMISSION_DENIED) {
            message = 'Location access was denied. Enable it in your browser settings to use this feature.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
            message = 'Your location is currently unavailable.';
        } else if (err.code === err.TIMEOUT) {
            message = 'Locating you took too long — try again.';
        }
        window.LAKbay.showToast(message, 'error');
        stopTracking();
    }

    function setButtonState(active) {
        const btn = document.getElementById('btn-locate');
        if (!btn) return;
        btn.classList.toggle('active', active);
        const label = btn.querySelector('.btn-text');
        if (label) label.textContent = active ? 'Stop' : 'Locate Me';
        btn.title = active ? 'Stop live location' : 'Show my live location on the map';
    }

    function startTracking() {
        if (!('geolocation' in navigator)) {
            window.LAKbay.showToast('Geolocation is not supported in this browser.', 'error');
            return;
        }
        if (!window.isSecureContext) {
            window.LAKbay.showToast('Live location needs HTTPS (it works on the deployed site).', 'error');
            return;
        }

        const opts = { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 };

        // One immediate fix with a flyTo + toast, then keep the marker live.
        navigator.geolocation.getCurrentPosition(
            pos => handlePosition(pos, { silent: false, fly: true }),
            handleError,
            opts
        );

        watchId = navigator.geolocation.watchPosition(
            pos => handlePosition(pos, { silent: true, fly: false }),
            handleError,
            opts
        );

        setButtonState(true);
    }

    function stopTracking() {
        if (watchId !== null) {
            navigator.geolocation.clearWatch(watchId);
            watchId = null;
        }
        clearPosition();
        setButtonState(false);
    }

    function toggleTracking() {
        if (watchId !== null) {
            stopTracking();
        } else {
            startTracking();
        }
    }

    function init() {
        const btn = document.getElementById('btn-locate');
        if (btn) btn.addEventListener('click', toggleTracking);
    }

    function onMapReady() {
        mapReady = true;
    }
    window.addEventListener('lakbay:map-ready', onMapReady, { once: true });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
