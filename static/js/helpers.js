const biomeColors = {
    "meadows": "yellowgreen",
    "forest": "forestgreen",
    "swamp": "peru",
    "mountain": "#969BA1",
    "ocean": "steelblue",
    "plains": "gold",
    "mistlands": "#6E52A8",
    "north": "#32AED1",
    "ashlands": "crimson",
    undefined: "#1B2A34",
};

const biomeOptions = [
    ["", "General"],
    ["ocean", "Water"],
    ["meadows", "Meadows"],
    ["forest", "Black Forest"],
    ["swamp", "Swamp"],
    ["mountain", "Mountain"],
    ["plains", "Plains"],
    ["mistlands", "Mistlands"],
    ["ashlands", "Ashlands"],
    ["north", "Deep North"],
];

const defaultAreaFill = "#FCFBFB";

const biomeFillColors = {
    "meadows": "#E9F4D2",
    "forest": "#CEE5CE",
    "swamp": "#F0DEC9",
    "mountain": "#E6E8EA",
    "ocean": "#E5F3FF",
    "plains": "#FAF3C8",
    "mistlands": "#E4DEF2",
    "north": "#D4EFF7",
    "ashlands": "#F8D0D8",
};

function biomeColor(name) {
    return biomeColors[name] || biomeColors[undefined];
}

function biomeLabel(name) {
    const found = biomeOptions.find(opt => opt[0] === (name || ""));
    return found ? found[1] : "General";
}

function areaFillColor(points) {
    if (!points || points.length === 0) return defaultAreaFill;
    const first = points[0].biome || "";
    if (!first || !biomeFillColors[first]) return defaultAreaFill;
    return points.every((pt) => (pt.biome || "") === first) ? biomeFillColors[first] : defaultAreaFill;
}

function distance(p1, p2) {
    const xD = Math.abs(p1.x - p2.x);
    const yD = Math.abs(p1.y - p2.y);
    return Math.sqrt(xD * xD + yD * yD);
}

function clampCoord(value) {
    return Math.max(-10000, Math.min(10000, Math.round(value)));
}

function polySummary(poly) {
    if (!poly || !poly.points) return "";
    for (let i = 0; i < poly.points.length; i++) {
        const label = poly.points[i].label;
        if (label && label.trim().length > 0) {
            return label.trim();
        }
    }
    return "";
}
