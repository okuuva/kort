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
    const longPressTimerRef = React.useRef(null);
    const longPressStartRef = React.useRef(null);
    const suppressClickRef = React.useRef(false);

    function clearLongPress() {
        if (longPressTimerRef.current !== null) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
        longPressStartRef.current = null;
    }

    React.useEffect(() => {
        clearLongPress();
        suppressClickRef.current = false;
        return clearLongPress;
    }, [activePolyId]);

    const visiblePolys = React.useMemo(() => {
        if (!polys || polys.length === 0) return [];
        const newest = polys.reduce((a, b) => (Number(a.id) > Number(b.id) ? a : b));
        return polys.filter(poly => {
            return poly.points.length > 1 || poly.kind === "marker" || poly.id === newest.id || poly.id === activePolyId;
        }).toSorted((a, b) => Number(b.id) - Number(a.id));
    }, [polys, activePolyId]);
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
            <li key={poly.id} className="poly-entry">
                <div className="polyitem-header">
                    <button
                        type="button"
                        className={"polyitem" + (isActivePoly(poly.id) ? " activepolyitem" : "")}
                        style={{ borderLeftColor: isActivePoly(poly.id) ? undefined : stripColor }}
                        onClick={() => togglePoly(poly)}
                        aria-expanded={showPoints}
                    >
                        <KindIcon kind={poly.kind} className="kind-icon" />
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

    return (
        <div id="listcontainer">
            <div className="list-header">
                <span className="list-header-title">
                    <span>Features</span>
                    <span className="list-header-count tabular">{visiblePolys.length}</span>
                </span>
            </div>
            {visiblePolys.length === 0 ? (
                <div className="list-empty">
                    No features charted yet. Enter coordinates above or pick a tool below to draw on the map.
                </div>
            ) : (
                <ul id="list" className="thinscroll">
                    {visiblePolys.map(renderPolyEntry)}
                </ul>
            )}
        </div>
    );
};
