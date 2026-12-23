const canvas = document.getElementById("mapCanvas");
const ctx = canvas ? canvas.getContext("2d") : null;
const mapLoader = document.getElementById("mapLoader");
const tooltip = document.getElementById("tooltip");
const infoBox = document.getElementById("infoBox");
const infoContent = document.getElementById("infoContent");
const closeInfoBtn = document.getElementById("closeInfoBtn");
const resetZoomBtn = document.getElementById("resetZoomBtn");

const districtMenuToggle = document.getElementById("districtMenuToggle");
const districtPanel = document.getElementById("districtPanel");
const districtSearch = document.getElementById("districtSearch");
const districtList = document.getElementById("districtList");

let width = window.innerWidth;
let height = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);

const projection = d3.geoMercator();
const path = d3.geoPath(projection, ctx);

let komiGeoJSON = null;
let museumsData = {};
let hoveredFeature = null;
let selectedFeature = null;
let zoomTransform = d3.zoomIdentity;

let animFrameId = null;
let introProgress = 0;
let lastFrameTime = performance.now();
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const coatImages = new Map();

const COLORS = {
    fill: "rgba(10, 21, 52, 0.78)",
    fillHover: "rgba(28, 66, 138, 0.88)",
    fillSelected: "rgba(28, 108, 92, 0.90)",
    border: "#e5b34b",
    borderHover: "#ffe082",
    label: "rgba(248, 250, 252, 0.94)",
    labelActive: "#ffe082"
};

const COMPACT_LABELS = [
    "сыктывдинский",
    "корткеросский",
    "усть-вымский",
    "сысольский",
    "койгородский",
    "прилузский",
    "княжпогостский"
];

const zoom = d3.zoom()
    .scaleExtent([0.8, 12])
    .on("zoom", (event) => {
        zoomTransform = event.transform;
    });

if (canvas) {
    d3.select(canvas).call(zoom);
}

function slugifyName(name) {
    const map = {
        "сыктывкар": "syktyvkar",
        "воркута": "vorkuta",
        "ухта": "ukhta",
        "усинск": "usinsk",
        "инта": "inta",
        "печора": "pechora",
        "вуктыл": "vuktyl",
        "сосногорск": "sosnogorsk",
        "троицко-печорский": "troitsko-pechorsky",
        "усть-цилемский": "ust-tsilemsky",
        "ижемский": "izhemsky",
        "усть-куломский": "ust-kulomsky",
        "корткеросский": "kortkerossky",
        "сыктывдинский": "syktyvdinsky",
        "княжпогостский": "knyazhpogostsky",
        "сысольский": "sysolsky",
        "койгородский": "koygorodsky",
        "прилузский": "priluzsky",
        "усть-вымский": "ust-vymsky",
        "удорский": "udorsky"
    };
    const key = name.toLowerCase();
    for (const [ru, slug] of Object.entries(map)) {
        if (key.includes(ru)) return slug;
    }
    return "";
}

function preloadCoats(features) {
    features.forEach(f => {
        const slug = slugifyName(getFeatureName(f));
        if (!slug || coatImages.has(slug)) return;
        const img = new Image();
        img.src = `media/coats/${slug}.png`;
        img.onload = () => coatImages.set(slug, img);
    });
}

function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!canvas || !ctx) return;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    updateProjection();
}

function showError(message) {
    if (mapLoader) mapLoader.classList.add("hidden");
    if (tooltip) {
        tooltip.style.display = "block";
        tooltip.style.left = "20px";
        tooltip.style.top = "80px";
        tooltip.textContent = message;
    }
}

async function fetchJsonStrict(url) {
    const res = await fetch(url, { cache: "default" });
    if (!res.ok) throw new Error(`Не удалось загрузить ${url} (HTTP ${res.status})`);
    return res.json();
}

async function init() {
    if (!canvas || !ctx) return;
    resizeCanvas();

    try {
        const [geoRes, museumRes] = await Promise.all([
            fetchJsonStrict("map/GeoJSON/Komi.geojson"),
            fetchJsonStrict("museums.json")
        ]);
        komiGeoJSON = geoRes;
        museumsData = museumRes;
        preloadCoats(komiGeoJSON.features);
        updateProjection();
        buildDistrictList();
        if (mapLoader) mapLoader.classList.add("hidden");
        startLoop();
    } catch (err) {
        showError(`Ошибка загрузки: ${err.message}`);
    }
}

function updateProjection() {
    if (!komiGeoJSON) return;
    const paddingX = width < 640 ? 22 : 72;
    const paddingTop = width < 640 ? 64 : 76;
    const paddingBottom = width < 640 ? 74 : 64;
    projection.fitExtent(
        [[paddingX, paddingTop], [width - paddingX, height - paddingBottom]],
        komiGeoJSON
    );
}

function getFeatureName(feature) {
    return (feature?.properties?.Name || feature?.properties?.name || "Район Республики Коми").trim();
}

function getShortLabel(name) {
    return name
        .replace(/муниципальный район/gi, "")
        .replace(/городской округ/gi, "")
        .replace(/муниципальный округ/gi, "")
        .replace(/район/gi, "")
        .replace(/\s+/g, " ")
        .trim();
}

function buildDistrictList(filterText = "") {
    if (!komiGeoJSON || !districtList) return;
    const query = filterText.trim().toLowerCase();

    const sorted = [...komiGeoJSON.features]
        .sort((a, b) => getFeatureName(a).localeCompare(getFeatureName(b), "ru"))
        .filter(f => getFeatureName(f).toLowerCase().includes(query));

    districtList.innerHTML = "";
    sorted.forEach(feature => {
        const li = document.createElement("li");
        li.textContent = getShortLabel(getFeatureName(feature));
        if (feature === selectedFeature) li.classList.add("active");
        li.addEventListener("click", () => {
            focusOnFeature(feature);
            if (districtPanel) districtPanel.classList.add("hidden");
        });
        districtList.appendChild(li);
    });
}

function focusOnFeature(feature) {
    selectedFeature = feature;
    hoveredFeature = feature;
    if (tooltip) tooltip.style.display = "none";

    const [[x0, y0], [x1, y1]] = path.bounds(feature);
    const dx = Math.max(x1 - x0, 1);
    const dy = Math.max(y1 - y0, 1);
    const x = (x0 + x1) / 2;
    const y = (y0 + y1) / 2;
    const scale = Math.max(1.5, Math.min(4.5, 0.52 / Math.max(dx / width, dy / height)));
    const translate = [width / 2 - scale * x, height / 2 - scale * y];

    d3.select(canvas)
        .transition()
        .duration(720)
        .ease(d3.easeCubicOut)
        .call(zoom.transform, d3.zoomIdentity.translate(translate[0], translate[1]).scale(scale));

    buildDistrictList(districtSearch ? districtSearch.value : "");
    openInfoCard(feature);
}

function drawCoatMarkerScreen(feature, sx, sy, isActive, isSyktyvkar) {
    const slug = slugifyName(getFeatureName(feature));
    const img = slug ? coatImages.get(slug) : null;
    const size = isSyktyvkar ? 24 : (isActive ? 20 : 14);
    const y = sy - (isSyktyvkar ? 18 : 14);

    ctx.save();
    if (img) {
        ctx.beginPath();
        ctx.arc(sx, y, size / 2 + 1.5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(8, 13, 30, 0.92)";
        ctx.fill();
        ctx.strokeStyle = isActive || isSyktyvkar ? "#ffe082" : "rgba(229, 179, 75, 0.85)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.drawImage(img, sx - size / 2, y - size / 2, size, size);
    } else if (isActive || isSyktyvkar) {
        ctx.beginPath();
        ctx.arc(sx, y, isSyktyvkar ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffe082";
        ctx.fill();
    }
    ctx.restore();
}

function drawRipple(feature, nowMs, phaseOffset = 0) {
    if (!feature || prefersReducedMotion) return;
    const centroid = path.centroid(feature);
    if (!centroid || Number.isNaN(centroid[0]) || Number.isNaN(centroid[1])) return;

    const cycle = (nowMs * 0.00055 + phaseOffset) % 1;
    const radius = (8 + cycle * 40) / Math.sqrt(zoomTransform.k);
    const alpha = (1 - cycle) * 0.55;

    ctx.save();
    ctx.strokeStyle = `rgba(255, 224, 130, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 1.6 / zoomTransform.k;
    ctx.beginPath();
    ctx.arc(centroid[0], centroid[1], radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

function render(nowMs = performance.now()) {
    if (!ctx) return;

    ctx.save();
    ctx.clearRect(0, 0, width, height);

    ctx.translate(zoomTransform.x, zoomTransform.y);
    ctx.scale(zoomTransform.k, zoomTransform.k);

    const pulse = prefersReducedMotion ? 0.5 : (0.5 + 0.5 * Math.sin(nowMs * 0.0024));
    const borderAlpha = 0.78 + pulse * 0.22;

    if (komiGeoJSON) {
        ctx.globalAlpha = Math.min(1, introProgress);

        komiGeoJSON.features.forEach(feature => {
            if (feature === hoveredFeature || feature === selectedFeature) return;
            ctx.beginPath();
            path(feature);
            ctx.fillStyle = COLORS.fill;
            ctx.fill();
            ctx.strokeStyle = `rgba(229, 179, 75, ${borderAlpha.toFixed(3)})`;
            ctx.lineWidth = 1.3 / zoomTransform.k;
            ctx.stroke();
        });

        [hoveredFeature, selectedFeature].forEach(feature => {
            if (!feature) return;
            const isSelected = feature === selectedFeature;
            ctx.save();
            ctx.beginPath();
            path(feature);
            ctx.fillStyle = isSelected ? COLORS.fillSelected : COLORS.fillHover;
            ctx.shadowColor = "rgba(255, 224, 130, 0.75)";
            ctx.shadowBlur = 22 + pulse * 10;
            ctx.fill();
            ctx.strokeStyle = COLORS.borderHover;
            ctx.lineWidth = (isSelected ? 2.6 : 2.1) / zoomTransform.k;
            ctx.stroke();
            ctx.restore();
        });

        if (selectedFeature) {
            drawRipple(selectedFeature, nowMs, 0);
            drawRipple(selectedFeature, nowMs, 0.5);
        }
    }

    ctx.restore();

    // Подписи и маркеры рисуются в экранных координатах — не раздуваются при зуме
    if (komiGeoJSON) {
        const placedBoxes = [];
        const isMobile = width < 640;
        const baseFont = isMobile ? 10 : 11;

        ctx.save();
        ctx.globalAlpha = Math.min(1, introProgress);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        const ordered = [...komiGeoJSON.features].sort((a, b) => {
            const aActive = a === selectedFeature || a === hoveredFeature ? 1 : 0;
            const bActive = b === selectedFeature || b === hoveredFeature ? 1 : 0;
            const aCap = getFeatureName(a).toLowerCase().includes("сыктывкар") ? 2 : 0;
            const bCap = getFeatureName(b).toLowerCase().includes("сыктывкар") ? 2 : 0;
            return (bActive + bCap) - (aActive + aCap);
        });

        ordered.forEach(feature => {
            const centroid = path.centroid(feature);
            if (!centroid || Number.isNaN(centroid[0]) || Number.isNaN(centroid[1])) return;

            const sx = centroid[0] * zoomTransform.k + zoomTransform.x;
            const sy = centroid[1] * zoomTransform.k + zoomTransform.y;
            if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) return;

            const name = getFeatureName(feature);
            const lower = name.toLowerCase();
            const isSyktyvkar = lower.includes("сыктывкар");
            const isActive = feature === hoveredFeature || feature === selectedFeature;
            const isCompact = COMPACT_LABELS.some(key => lower.includes(key));

            if (isCompact && !isActive && zoomTransform.k < 2.2) return;

            drawCoatMarkerScreen(feature, sx, sy, isActive, isSyktyvkar);

            const label = getShortLabel(name);
            const fontSize = isSyktyvkar || isActive ? baseFont + 1 : baseFont;
            ctx.font = `${isSyktyvkar || isActive ? 700 : 600} ${fontSize}px 'Segoe UI', system-ui, sans-serif`;

            const textWidth = ctx.measureText(label).width;
            const box = {
                x0: sx - textWidth / 2 - 4,
                y0: sy - fontSize / 2 - 2,
                x1: sx + textWidth / 2 + 4,
                y1: sy + fontSize / 2 + 2
            };

            const overlaps = placedBoxes.some(b =>
                !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1)
            );
            if (overlaps && !isActive && !isSyktyvkar) return;

            placedBoxes.push(box);
            ctx.fillStyle = isActive || isSyktyvkar ? COLORS.labelActive : COLORS.label;
            ctx.shadowColor = "rgba(6, 9, 19, 0.98)";
            ctx.shadowBlur = 5;
            ctx.fillText(label, sx, sy);
            ctx.shadowBlur = 0;
        });

        ctx.restore();
    }
}

function tick(nowMs) {
    const dt = Math.min(nowMs - lastFrameTime, 100);
    lastFrameTime = nowMs;
    if (introProgress < 1) {
        introProgress = Math.min(1, introProgress + (prefersReducedMotion ? 1 : dt / 650));
    }
    render(nowMs);
    animFrameId = requestAnimationFrame(tick);
}

function startLoop() {
    if (animFrameId) cancelAnimationFrame(animFrameId);
    lastFrameTime = performance.now();
    animFrameId = requestAnimationFrame(tick);
}

document.addEventListener("visibilitychange", () => {
    if (document.hidden && animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
    } else if (!document.hidden && komiGeoJSON) {
        startLoop();
    }
});

function findMuseumEntry(regionName) {
    const lower = regionName.toLowerCase();
    for (const [key, entry] of Object.entries(museumsData)) {
        if (lower.includes(key.toLowerCase()) || key.toLowerCase().includes(lower)) return entry;
    }
    return null;
}

function renderExhibitsBlock(exhibits) {
    if (!exhibits || !exhibits.length) {
        return `<div class="exhibit-empty">Экспонаты этого суда готовятся к публикации.</div>`;
    }
    const cards = exhibits.map(item => {
        const media = item.image
            ? `<img class="exhibit-img" src="${item.image}" alt="${item.title || "Экспонат"}" loading="lazy">`
            : `<div class="exhibit-placeholder">Фото<br>(скоро)</div>`;
        const meta = [item.type, item.year].filter(Boolean).join(" • ");
        return `<article class="exhibit-card">${media}<div class="exhibit-body">${meta ? `<span class="exhibit-meta">${meta}</span>` : ""}<h4>${item.title || "Архивный экспонат"}</h4>${item.description ? `<p>${item.description}</p>` : ""}</div></article>`;
    }).join("");
    return `<div class="exhibits-list">${cards}</div>`;
}

function normalizeSights(sights, slug) {
    if (!Array.isArray(sights) || !sights.length) return [];
    return sights.map((entry, idx) => {
        if (typeof entry === "string") {
            const fallbackSrc = slug ? `media/sights/${slug}_${idx + 1}.jpg` : "";
            return { title: entry, image: fallbackSrc, description: "" };
        }
        return {
            title: entry?.title || "Достопримечательность",
            image: entry?.image || (slug ? `media/sights/${slug}_${idx + 1}.jpg` : ""),
            description: entry?.description || ""
        };
    });
}

function renderSightsBlock(sights, slug) {
    const items = normalizeSights(sights, slug);
    if (!items.length) {
        return `<div class="exhibit-empty">Достопримечательности будут добавлены позже.</div>`;
    }
    const cards = items.map((item, idx) => {
        const safeTitle = String(item.title).replace(/"/g, "&quot;");
        const imgHtml = item.image
            ? `<button class="sight-media-btn" type="button" data-sight-src="${item.image}" data-sight-title="${safeTitle}">
                   <img class="sight-img" src="${item.image}" alt="${safeTitle}" loading="lazy">
                   <span class="sight-zoom-hint">Открыть фото</span>
               </button>`
            : `<div class="sight-placeholder">Фото #${idx + 1} (скоро)</div>`;
        const descHtml = item.description ? `<p>${item.description}</p>` : "";
        return `
            <article class="sight-card">
                ${imgHtml}
                <div class="sight-body">
                    <h4>${item.title}</h4>
                    ${descHtml}
                </div>
            </article>
        `;
    }).join("");
    return `<div class="sights-grid">${cards}</div>`;
}

function openLightbox(src, title) {
    let box = document.getElementById("sightLightbox");
    if (!box) {
        box = document.createElement("div");
        box.id = "sightLightbox";
        box.className = "sight-lightbox";
        box.innerHTML = `
            <button class="lightbox-close" type="button" aria-label="Закрыть">✕</button>
            <img id="lightboxImg" alt="">
            <div id="lightboxCaption" class="lightbox-caption"></div>
        `;
        document.body.appendChild(box);
        box.addEventListener("click", (e) => {
            if (e.target === box || e.target.classList.contains("lightbox-close")) {
                box.classList.remove("open");
            }
        });
    }
    const img = box.querySelector("#lightboxImg");
    const cap = box.querySelector("#lightboxCaption");
    if (img) img.src = src;
    if (cap) cap.textContent = title || "";
    box.classList.add("open");
}

function openInfoCard(feature) {
    if (!infoBox || !infoContent) return;

    const name = getFeatureName(feature);
    const slug = slugifyName(name);
    const data = findMuseumEntry(name);
    const title = data?.title || name;
    const courtName = data?.court || "Районный / городской суд";
    const history = data?.history || "Материалы для этого района готовятся к публикации.";

    const videoBlock = data?.video
        ? `<div class="video-wrapper" data-video-src="${data.video}">
               <button class="video-poster-btn" type="button">
                   <span class="video-play-icon" aria-hidden="true">▶</span>
                   <span>Загрузить и воспроизвести ролик</span>
               </button>
           </div>`
        : "";

    const photoBefore = data?.photoBefore
        ? `<img src="${data.photoBefore}" alt="Было" loading="lazy"><div>Было</div>`
        : `<div>Архивное фото<br>(скоро)</div>`;
    const photoAfter = data?.photoAfter
        ? `<img src="${data.photoAfter}" alt="Стало" loading="lazy"><div>Стало</div>`
        : `<div>Современное здание<br>(скоро)</div>`;
    const audioBlock = data?.audio
        ? `<audio controls preload="none" src="${data.audio}"></audio>`
        : `<p style="font-size: 13px; color: #94a3b8;">Аудиорассказ готовится к записи.</p>`;

    infoContent.innerHTML = `
        <span class="district-badge">${courtName}</span>
        <h2>${title}</h2>
        ${videoBlock}
        <p class="summary">${history}</p>
        <div class="section-block">
            <h3>Здание суда: было / стало</h3>
            <div class="photo-grid">
                <div class="photo-card">${photoBefore}</div>
                <div class="photo-card">${photoAfter}</div>
            </div>
        </div>
        <div class="section-block">
            <h3>Экспонаты и документы</h3>
            ${renderExhibitsBlock(data?.exhibits)}
        </div>
        <div class="section-block">
            <h3>Голос истории</h3>
            ${audioBlock}
        </div>
        <div class="section-block">
            <h3>Край и достопримечательности</h3>
            ${renderSightsBlock(data?.sights, slug)}
        </div>
    `;

    const posterBtn = infoContent.querySelector(".video-poster-btn");
    if (posterBtn) {
        posterBtn.addEventListener("click", () => {
            const wrapper = posterBtn.closest(".video-wrapper");
            const src = wrapper?.dataset?.videoSrc;
            if (!wrapper || !src) return;
            wrapper.innerHTML = `<video autoplay loop muted playsinline controls preload="metadata" src="${src}"></video>`;
        });
    }

    infoContent.querySelectorAll(".sight-media-btn").forEach(btn => {
        const img = btn.querySelector("img");
        if (img) {
            img.addEventListener("error", () => {
                const card = btn.closest(".sight-card");
                if (!card) return;
                const placeholder = document.createElement("div");
                placeholder.className = "sight-placeholder";
                placeholder.textContent = "Фото добавится в media/sights/";
                btn.replaceWith(placeholder);
            }, { once: true });
        }
        btn.addEventListener("click", () => {
            const src = btn.dataset.sightSrc;
            const caption = btn.dataset.sightTitle || "";
            if (src) openLightbox(src, caption);
        });
    });

    infoBox.classList.remove("hidden");
    document.body.classList.add("card-open");
}

function closeInfoCard() {
    if (infoBox) infoBox.classList.add("hidden");
    document.body.classList.remove("card-open");
    selectedFeature = null;
    buildDistrictList(districtSearch ? districtSearch.value : "");
}

if (districtMenuToggle && districtPanel) {
    districtMenuToggle.addEventListener("click", () => {
        districtPanel.classList.toggle("hidden");
        if (!districtPanel.classList.contains("hidden") && districtSearch) districtSearch.focus();
    });
}

if (districtSearch) {
    districtSearch.addEventListener("input", (e) => buildDistrictList(e.target.value));
}

if (canvas) {
    canvas.addEventListener("mousemove", (e) => {
        if (!komiGeoJSON) return;
        const [mx, my] = projection.invert([
            (e.offsetX - zoomTransform.x) / zoomTransform.k,
            (e.offsetY - zoomTransform.y) / zoomTransform.k
        ]);
        const found = komiGeoJSON.features.find(f => d3.geoContains(f.geometry, [mx, my])) || null;
        if (found !== hoveredFeature) {
            hoveredFeature = found;
            canvas.style.cursor = found ? "pointer" : "grab";
        }
        if (tooltip && width >= 640) {
            if (hoveredFeature) {
                tooltip.textContent = getFeatureName(hoveredFeature);
                tooltip.style.display = "block";
                tooltip.style.left = `${e.clientX + 14}px`;
                tooltip.style.top = `${e.clientY + 14}px`;
            } else {
                tooltip.style.display = "none";
            }
        }
    });

    canvas.addEventListener("click", (e) => {
        if (!komiGeoJSON) return;
        const rect = canvas.getBoundingClientRect();
        const [mx, my] = projection.invert([
            (e.offsetX - rect.left - zoomTransform.x) / zoomTransform.k,
            (e.offsetY - rect.top - zoomTransform.y) / zoomTransform.k
        ]);
        const found = komiGeoJSON.features.find(f => d3.geoContains(f.geometry, [mx, my])) || null;
        if (found) {
            selectedFeature = found;
            hoveredFeature = found;
            if (tooltip) tooltip.style.display = "none";
            buildDistrictList(districtSearch ? districtSearch.value : "");
            openInfoCard(found);
        } else {
            closeInfoCard();
        }
    });
}

if (closeInfoBtn) closeInfoBtn.addEventListener("click", closeInfoCard);

if (resetZoomBtn && canvas) {
    resetZoomBtn.addEventListener("click", () => {
        d3.select(canvas).transition().duration(600).ease(d3.easeCubicOut).call(zoom.transform, d3.zoomIdentity);
    });
}

window.addEventListener("resize", resizeCanvas);
init();
