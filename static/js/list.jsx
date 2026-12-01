const SORT_STORAGE_KEY = "kort-list-sort";
const COLLAPSED_STORAGE_KEY = "kort-list-collapsed";
const SORT_OPTIONS = [
    { key: "created", label: "Created", defaultDir: "desc", ascLabel: "Oldest", descLabel: "Newest" },
    { key: "name", label: "Name", defaultDir: "asc", ascLabel: "A–Z", descLabel: "Z–A" },
    { key: "creator", label: "Creator", defaultDir: "asc", ascLabel: "A–Z", descLabel: "Z–A" },
    { key: "biome", label: "Biome", defaultDir: "asc", ascLabel: "Asc", descLabel: "Desc" },
];
const VALID_SORT_KEYS = new Set(SORT_OPTIONS.map(opt => opt.key));

const KIND_GROUPS = [
    { key: "outline", kind: "outline", title: "Outlines" },
    { key: "track", kind: "track", title: "Tracks" },
    { key: "marker", kind: "marker", title: "Markers" },
];
const KNOWN_KINDS = new Set(KIND_GROUPS.map(g => g.kind));

const BIOME_ORDER = {};
biomeOptions.forEach((opt, idx) => {
    if (opt[0]) {
        BIOME_ORDER[opt[0]] = idx;
    }
});

function loadSavedSort() {
    try {
        const raw = localStorage.getItem(SORT_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && VALID_SORT_KEYS.has(parsed.by) && (parsed.dir === "asc" || parsed.dir === "desc")) {
                return parsed;
            }
        }
    } catch (_err) {
        // Ignore storage errors.
    }
    return { by: "created", dir: "desc" };
}

function loadSavedCollapsed() {
    try {
        const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
                return parsed;
            }
        }
    } catch (_err) {
        // Ignore storage errors.
    }
    return {};
}

function polyPrimaryBiome(poly) {
    if (!poly || !poly.points) return "";
    const counts = {};
    let best = "";
    let bestCount = 0;
    for (let i = 0; i < poly.points.length; i++) {
        const b = poly.points[i].biome || "";
        if (!b) continue;
        counts[b] = (counts[b] || 0) + 1;
        if (counts[b] > bestCount) {
            bestCount = counts[b];
            best = b;
        }
    }
    return best;
}

function polyCreatedTimestamp(poly) {
    if (poly && poly.created) {
        const ts = Date.parse(poly.created);
        if (!Number.isNaN(ts) && ts > 0) return ts;
    }
    return 0;
}

function compareCreatedDesc(a, b) {
    const ta = polyCreatedTimestamp(a);
    const tb = polyCreatedTimestamp(b);
    if (ta > 0 && tb > 0 && ta !== tb) return tb - ta;
    return Number(b.id) - Number(a.id);
}

const PolyList = ({
    polys,
    activePolyId,
    setActivePolyId,
    activePoint,
    setActivePoint,
    getUser,
    remove,
    editing,
    setEditing,
    selected,
    setSelected,
    setLastSelected,
    onToggleSelect,
    onFocusPoly,
}) => {
    const [sort, setSort] = React.useState(loadSavedSort);
    const [sortMenuOpen, setSortMenuOpen] = React.useState(false);
    const [collapsedGroups, setCollapsedGroups] = React.useState(loadSavedCollapsed);
    const longPressTimerRef = React.useRef(null);
    const longPressStartRef = React.useRef(null);
    const suppressClickRef = React.useRef(false);
    const activePointElRef = React.useRef(null);
    const pendingScrollRef = React.useRef(false);
    const sortMenuRef = React.useRef(null);

    React.useEffect(() => {
        if (!sortMenuOpen) return;

        function onPointerDown(e) {
            if (sortMenuRef.current && !sortMenuRef.current.contains(e.target)) {
                setSortMenuOpen(false);
            }
        }

        function onKeyDown(e) {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopImmediatePropagation();
                setSortMenuOpen(false);
            }
        }

        document.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            window.removeEventListener("keydown", onKeyDown, true);
        };
    }, [sortMenuOpen]);

    function clearLongPress() {
        if (longPressTimerRef.current !== null) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
        longPressStartRef.current = null;
    }

    function updateSort(next) {
        setSort(next);
        try {
            localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(next));
        } catch (_err) {
            // Ignore storage errors.
        }
    }

    function toggleGroup(groupKey) {
        setCollapsedGroups(prev => {
            const next = Object.assign({}, prev);
            if (next[groupKey]) {
                delete next[groupKey];
            } else {
                next[groupKey] = true;
            }
            try {
                localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(next));
            } catch (_err) {
                // Ignore storage errors.
            }
            return next;
        });
    }

    React.useEffect(() => {
        clearLongPress();
        suppressClickRef.current = false;
        return clearLongPress;
    }, [activePolyId]);

    const filteredPolys = React.useMemo(() => {
        if (!polys || polys.length === 0) return [];
        const newest = polys.reduce((a, b) => (Number(a.id) > Number(b.id) ? a : b));
        return polys.filter(poly => {
            return poly.points.length > 1 || poly.kind === "marker" || poly.id === newest.id || poly.id === activePolyId;
        });
    }, [polys, activePolyId]);

    React.useEffect(() => {
        if (activePoint) {
            pendingScrollRef.current = true;
        }
        if (!activePolyId || !polys) return;
        const active = polys.find(poly => poly.id === activePolyId);
        if (!active) return;
        const groupKey = KNOWN_KINDS.has(active.kind) ? active.kind : "other";
        setCollapsedGroups(prev => {
            if (!prev[groupKey]) return prev;
            const next = Object.assign({}, prev);
            delete next[groupKey];
            try {
                localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(next));
            } catch (_err) {
                // Ignore storage errors.
            }
            return next;
        });
    }, [activePoint, activePolyId]);

    React.useEffect(() => {
        if (!pendingScrollRef.current) return;
        const el = activePointElRef.current;
        if (!activePoint || !el) return;
        pendingScrollRef.current = false;
        const listEl = el.closest("#list");
        const bodyEl = el.closest(".sidebar-body");
        const container = (listEl && listEl.scrollHeight > listEl.clientHeight) ? listEl : bodyEl;
        if (container) {
            const cRect = container.getBoundingClientRect();
            const eRect = el.getBoundingClientRect();
            let visibleTop = cRect.top;
            const group = el.closest(".list-group");
            const groupHeader = group && group.querySelector(".list-group-header");
            if (groupHeader) {
                visibleTop = Math.max(visibleTop, groupHeader.getBoundingClientRect().bottom);
            }
            const entry = el.closest(".poly-entry");
            const polyHeader = entry && entry.querySelector(".polyitem-header");
            if (polyHeader) {
                visibleTop = Math.max(visibleTop, polyHeader.getBoundingClientRect().bottom);
            }
            if (eRect.top >= visibleTop && eRect.bottom <= cRect.bottom) {
                return;
            }
        }
        el.scrollIntoView({ block: "center", behavior: "smooth" });
    }, [activePoint, activePolyId, collapsedGroups]);

    if (polys === undefined) {
        return null;
    }

    function isActivePoly(polyId) {
        return activePolyId === polyId;
    }

    function isActivePoint(polyId, index, point) {
        if (activePoint === undefined) return false;
        if (activePoint.polyId !== undefined && activePoint.index !== undefined) {
            return activePoint.polyId === polyId && activePoint.index === index;
        }
        return String(activePoint.x) === String(point.x) && String(activePoint.y) === String(point.y);
    }

    function togglePoly(poly) {
        if (isActivePoly(poly.id)) {
            setActivePolyId("");
            if (activePoint && activePoint.polyId === poly.id) {
                setActivePoint(undefined);
            }
            return;
        }
        setActivePolyId(poly.id);
        if (activePoint && activePoint.polyId !== poly.id) {
            setActivePoint(undefined);
        }
        if (onFocusPoly) {
            onFocusPoly(poly);
        }
    }

    function startLongPress(e, polyId, index, selecting) {
        suppressClickRef.current = false;
        if (e.shiftKey) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (e.target && e.target.closest && e.target.closest("button")) return;
        clearLongPress();
        longPressStartRef.current = { x: e.clientX, y: e.clientY };
        longPressTimerRef.current = setTimeout(() => {
            longPressTimerRef.current = null;
            longPressStartRef.current = null;
            suppressClickRef.current = true;
            onToggleSelect(polyId, index, selecting);
        }, 420);
    }

    function moveLongPress(e) {
        const start = longPressStartRef.current;
        if (!start) return;
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
            clearLongPress();
        }
    }

    function ownerNameOf(poly) {
        const users = getUser(poly.userId);
        return users && users.length > 0 ? users[0].name : "";
    }

    function comparePolys(a, b) {
        const dir = sort.dir === "asc" ? 1 : -1;

        if (sort.by === "created") {
            return -dir * compareCreatedDesc(a, b);
        }
        if (sort.by === "name") {
            const na = polySummary(a);
            const nb = polySummary(b);
            if (!na && !nb) return compareCreatedDesc(a, b);
            if (!na) return 1;
            if (!nb) return -1;
            const cmp = na.localeCompare(nb, undefined, { sensitivity: "base", numeric: true });
            return cmp !== 0 ? dir * cmp : compareCreatedDesc(a, b);
        }
        if (sort.by === "creator") {
            const ua = ownerNameOf(a);
            const ub = ownerNameOf(b);
            if (!ua && !ub) return compareCreatedDesc(a, b);
            if (!ua) return 1;
            if (!ub) return -1;
            const cmp = ua.localeCompare(ub, undefined, { sensitivity: "base", numeric: true });
            return cmp !== 0 ? dir * cmp : compareCreatedDesc(a, b);
        }
        if (sort.by === "biome") {
            const ba = polyPrimaryBiome(a);
            const bb = polyPrimaryBiome(b);
            if (!ba && !bb) return compareCreatedDesc(a, b);
            if (!ba) return 1;
            if (!bb) return -1;
            const ra = BIOME_ORDER[ba] || 999;
            const rb = BIOME_ORDER[bb] || 999;
            if (ra !== rb) return dir * (ra - rb);
            return compareCreatedDesc(a, b);
        }
        return compareCreatedDesc(a, b);
    }

    const visiblePolys = filteredPolys.toSorted(comparePolys);
    function renderPolyEntry(poly) {
        const isOutline = poly.kind === "outline";
        const isSingleMarker = poly.kind === "marker" && poly.points.length === 1;
        const showPoints = activePolyId === poly.id && !isSingleMarker;
        const selectedSet = (showPoints && isOutline)
            ? new Set(selected.filter(i => i >= 0 && i < poly.points.length))
            : new Set();
        const selecting = selectedSet.size > 0;
        let points;

        if (showPoints) {
            points = poly.points.map((point, i) => {
                const isEditing = editing && editing.polyId === poly.id && editing.index === i;
                const isSelected = selectedSet.has(i);
                const isPointActive = isActivePoint(poly.id, i, point);
                const pointClass = "pointitem" +
                    (!selecting && isPointActive ? " activepoint" : "") +
                    (isEditing ? " editingpoint" : "") +
                    (isSelected ? " selectedpoint" : "");

                return (
                    <li
                        ref={isPointActive ? activePointElRef : null}
                        className={pointClass}
                        key={i}
                        onMouseDown={(e) => { if (isOutline && e.shiftKey) e.preventDefault(); }}
                        onPointerDown={isOutline ? (e) => startLongPress(e, poly.id, i, selecting) : undefined}
                        onPointerMove={isOutline ? moveLongPress : undefined}
                        onPointerUp={isOutline ? clearLongPress : undefined}
                        onPointerCancel={isOutline ? clearLongPress : undefined}
                        onPointerLeave={isOutline ? clearLongPress : undefined}
                        onContextMenu={isOutline ? (e) => {
                            if (longPressTimerRef.current !== null || suppressClickRef.current) {
                                e.preventDefault();
                            }
                        } : undefined}
                        onClick={(e) => {
                            if (suppressClickRef.current) {
                                suppressClickRef.current = false;
                                return;
                            }
                            if (isOutline && (selecting || e.shiftKey)) {
                                onToggleSelect(poly.id, i, e.shiftKey);
                                return;
                            }
                            if (isActivePoint(poly.id, i, point)) {
                                setActivePoint(undefined);
                                if (isOutline) {
                                    setLastSelected(null);
                                }
                                return;
                            }
                            setActivePoint(Object.assign({}, point, { polyId: poly.id, index: i }));
                            if (isOutline) {
                                setLastSelected(i);
                            }
                        }}
                    >
                        {isOutline && (
                            <span className="point-biome-badge" title={biomeLabel(point.biome)}>
                                <BiomeIcon biome={point.biome} className="point-biome-icon" />
                            </span>
                        )}
                        <div className="point-main">
                            <span className="pointxy tabular">{point.x}, {point.y}</span>
                            {point.label && <span className="pointlabel" title={point.label}>{point.label}</span>}
                        </div>
                        {selecting ? (
                            <span
                                className={"point-select-mark" + (isSelected ? " is-selected" : "")}
                                aria-hidden="true"
                            >
                                {isSelected && (
                                    <svg viewBox="0 0 12 12">
                                        <path d="M2.5 6.2 L4.9 8.6 L9.5 3.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                )}
                            </span>
                        ) : (
                            <div className="pointactions">
                                <button
                                    type="button"
                                    className="point-btn"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setActivePoint(Object.assign({}, point, { polyId: poly.id, index: i }));
                                        setSelected([]);
                                        setEditing({ polyId: poly.id, index: i, point: point });
                                    }}
                                >
                                    Edit
                                </button>
                                <button
                                    type="button"
                                    className="point-btn point-btn-del"
                                    onClick={(e) => { e.stopPropagation(); remove(poly.id, i).catch(err => { console.error(err); }); }}
                                >
                                    Delete
                                </button>
                            </div>
                        )}
                    </li>
                );
            });
        }

        const users = getUser(poly.userId);
        const ownerName = users && users.length > 0 ? users[0].name : "";
        const summary = polySummary(poly);
        const firstPoint = poly.points[0];
        const fallbackTitle = firstPoint ? `(${firstPoint.x}, ${firstPoint.y})` : "Unnamed";
        const stripColor = isOutline ? biomeColor(polyPrimaryBiome(poly)) : undefined;
        const showCount = poly.kind !== "marker" || poly.points.length > 1;

        if (isSingleMarker) {
            const markerActive = isActivePoly(poly.id) || isActivePoint(poly.id, 0, firstPoint);
            const toggleMarker = () => {
                if (markerActive) {
                    setActivePolyId("");
                    setActivePoint(undefined);
                    return;
                }
                setActivePolyId(poly.id);
                setActivePoint(Object.assign({}, firstPoint, { polyId: poly.id, index: 0 }));
            };

            return (
                <li key={poly.id} className="poly-entry">
                    <div
                        ref={markerActive ? activePointElRef : null}
                        role="button"
                        tabIndex={0}
                        className={"polyitem marker-card" + (markerActive ? " activepolyitem" : "")}
                        onClick={toggleMarker}
                        onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                toggleMarker();
                            }
                        }}
                        aria-expanded={markerActive}
                    >
                        <div className="poly-title-group">
                            {summary ? (
                                <span className="poly-title">{summary}</span>
                            ) : (
                                <span className="poly-title poly-title-unnamed tabular">{fallbackTitle}</span>
                            )}
                            {ownerName && <span className="poly-owner">{ownerName}</span>}
                        </div>
                        {markerActive && (
                            <div className="marker-card-footer">
                                <span className="marker-coords tabular">{firstPoint.x}, {firstPoint.y}</span>
                                <div className="marker-card-actions">
                                    <button
                                        type="button"
                                        className="point-btn"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setActivePolyId(poly.id);
                                            setActivePoint(Object.assign({}, firstPoint, { polyId: poly.id, index: 0 }));
                                            setSelected([]);
                                            setEditing({ polyId: poly.id, index: 0, point: firstPoint });
                                        }}
                                    >
                                        Edit
                                    </button>
                                    <button
                                        type="button"
                                        className="point-btn point-btn-del"
                                        onClick={(e) => { e.stopPropagation(); remove(poly.id, 0).catch(err => { console.error(err); }); }}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </li>
            );
        }

        return (
            <li key={poly.id} className={"poly-entry" + (showPoints ? " is-active-poly" : "")}>
                <div className="polyitem-header">
                    <button
                        type="button"
                        className={"polyitem" + (isActivePoly(poly.id) ? " activepolyitem" : "")}
                        style={{ borderLeftColor: isActivePoly(poly.id) ? undefined : stripColor }}
                        onClick={() => togglePoly(poly)}
                        aria-expanded={showPoints}
                    >
                        <div className="poly-title-group">
                            {summary ? (
                                <span className="poly-title">{summary}</span>
                            ) : (
                                <span className="poly-title poly-title-unnamed tabular">{fallbackTitle}</span>
                            )}
                            {ownerName && <span className="poly-owner">{ownerName}</span>}
                        </div>
                        {showCount && (
                            <span className="polysize tabular" title={`${poly.points.length} ${poly.points.length === 1 ? "point" : "points"}`}>
                                {poly.points.length}
                            </span>
                        )}
                    </button>
                </div>
                {showPoints && (
                    <div className="pointset-wrap">
                        {isOutline && poly.points.length > 1 && (
                            <div className="pointset-hint">
                                {selecting
                                    ? "Click points to toggle · Esc to clear"
                                    : "Shift-click or hold a point to select biomes."}
                            </div>
                        )}
                        <ul className="pointset">{points}</ul>
                    </div>
                )}
            </li>
        );
    }

    const grouped = KIND_GROUPS
        .map(g => ({
            key: g.key,
            kind: g.kind,
            title: g.title,
            entries: visiblePolys.filter(poly => poly.kind === g.kind),
        }))
        .filter(g => g.entries.length > 0);

    const otherEntries = visiblePolys.filter(poly => !KNOWN_KINDS.has(poly.kind));
    if (otherEntries.length > 0) {
        grouped.push({ key: "other", kind: "outline", title: "Other", entries: otherEntries });
    }

    const activeSortOption = SORT_OPTIONS.find(opt => opt.key === sort.by) || SORT_OPTIONS[0];
    const renderSortArrow = (dir) => (
        <svg className="list-sort-arrow" viewBox="0 0 12 12" aria-hidden="true">
            {dir === "asc" ? (
                <path d="M6 10 L6 2.5 M3.2 5.3 L6 2.5 L8.8 5.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
                <path d="M6 2 L6 9.5 M3.2 6.7 L6 9.5 L8.8 6.7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            )}
        </svg>
    );

    return (
        <div id="listcontainer">
            <div className="list-header">
                <span className="list-header-title">
                    <span>Features</span>
                    <span className="list-header-count tabular">{visiblePolys.length}</span>
                </span>
                {visiblePolys.length > 1 && (
                    <div className="list-sort" ref={sortMenuRef}>
                        <button
                            type="button"
                            className={"list-sort-trigger" + (sortMenuOpen ? " is-open" : "")}
                            aria-haspopup="menu"
                            aria-expanded={sortMenuOpen}
                            title={`Sort by ${activeSortOption.label} (${sort.dir === "asc" ? activeSortOption.ascLabel : activeSortOption.descLabel})`}
                            onClick={() => setSortMenuOpen(open => !open)}
                        >
                            <span>Sort: {activeSortOption.label}</span>
                            {renderSortArrow(sort.dir)}
                        </button>
                        {sortMenuOpen && (
                            <div className="list-sort-menu" role="menu" aria-label="Sort features">
                                <div className="list-sort-section">Sort by</div>
                                {SORT_OPTIONS.map(opt => {
                                    const isActive = sort.by === opt.key;
                                    return (
                                        <button
                                            key={opt.key}
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={isActive}
                                            className={"list-sort-item" + (isActive ? " is-active" : "")}
                                            onClick={() => {
                                                if (isActive) {
                                                    setSortMenuOpen(false);
                                                } else {
                                                    updateSort({ by: opt.key, dir: sort.dir });
                                                }
                                            }}
                                        >
                                            <span className="list-sort-check" aria-hidden="true">
                                                {isActive && (
                                                    <svg viewBox="0 0 12 12">
                                                        <path d="M2.2 6.2 L4.8 8.8 L9.8 3.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                                                    </svg>
                                                )}
                                            </span>
                                            <span className="list-sort-item-label">{opt.label}</span>
                                        </button>
                                    );
                                })}
                                <div className="list-sort-divider" role="separator" />
                                <div className="list-sort-section">Order</div>
                                {[
                                    { dir: "asc", label: "Ascending", hint: activeSortOption.ascLabel },
                                    { dir: "desc", label: "Descending", hint: activeSortOption.descLabel },
                                ].map(item => {
                                    const isActive = sort.dir === item.dir;
                                    return (
                                        <button
                                            key={item.dir}
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={isActive}
                                            className={"list-sort-item" + (isActive ? " is-active" : "")}
                                            onClick={() => {
                                                if (isActive) {
                                                    setSortMenuOpen(false);
                                                } else {
                                                    updateSort({ by: sort.by, dir: item.dir });
                                                }
                                            }}
                                        >
                                            <span className="list-sort-check" aria-hidden="true">
                                                {isActive && (
                                                    <svg viewBox="0 0 12 12">
                                                        <path d="M2.2 6.2 L4.8 8.8 L9.8 3.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                                                    </svg>
                                                )}
                                            </span>
                                            <span className="list-sort-item-label">{item.label}</span>
                                            {item.hint !== "Asc" && item.hint !== "Desc" && (
                                                <span className="list-sort-item-hint">{item.hint}</span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>
            {visiblePolys.length === 0 ? (
                <div className="list-empty">
                    No features charted yet. Enter coordinates above or pick a tool below to draw on the map.
                </div>
            ) : (
                <div id="list" className="thinscroll">
                    {grouped.map(group => {
                        const isCollapsed = Boolean(collapsedGroups[group.key]);
                        return (
                            <section key={group.key} className="list-group" aria-label={group.title}>
                                <button
                                    type="button"
                                    className={"list-group-header" + (isCollapsed ? " is-collapsed" : "")}
                                    onClick={() => toggleGroup(group.key)}
                                    aria-expanded={!isCollapsed}
                                >
                                    <span className="list-group-title">
                                        <svg className="list-group-chevron" viewBox="0 0 10 10" aria-hidden="true">
                                            <path d="M2.2 3.3 L5 6.3 L7.8 3.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                        <KindIcon kind={group.kind} className="kind-icon list-group-icon" />
                                        <span>{group.title}</span>
                                        <span className="list-group-count tabular">{group.entries.length}</span>
                                    </span>
                                </button>
                                {!isCollapsed && (
                                    <ul className="list-group-items">
                                        {group.entries.map(renderPolyEntry)}
                                    </ul>
                                )}
                            </section>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
