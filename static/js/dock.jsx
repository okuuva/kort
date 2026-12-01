const MIXED_BIOME = "__mixed__";

const DrawDock = ({
    signedIn,
    polys,
    activePolyId,
    activePoly,
    editing,
    setEditing,
    selected,
    setSelected,
    update,
    updateBiome,
    drawKind,
    drawTargetPolyId,
    drawPoints,
    drawBiome,
    setDrawBiome,
    drawLabel,
    setDrawLabel,
    drawError,
    drawSaving,
    canFinishDraw,
    startDrawing,
    onAddDrawPoint,
    onSendPing,
    undoDrawPoint,
    finishDrawing,
    cancelDrawing,
}) => {
    const xInputRef = React.useRef();
    const labelRef = React.useRef();
    const fromInputRef = React.useRef(false);
    const [coordX, setCoordX] = React.useState("");
    const [coordZ, setCoordZ] = React.useState("");
    const [editX, setEditX] = React.useState("");
    const [editZ, setEditZ] = React.useState("");
    const [editLabel, setEditLabel] = React.useState("");
    const [editBiome, setEditBiome] = React.useState("");
    const [bulkBiomeDirty, setBulkBiomeDirty] = React.useState(false);
    const [editError, setEditError] = React.useState("");
    const [editSaving, setEditSaving] = React.useState(false);

    const isMarker = drawKind === "marker";
    const isPing = drawKind === "ping";
    const isExtending = Boolean(drawTargetPolyId);

    const editingPoly = editing && polys ? polys.find(poly => poly.id === editing.polyId) : null;
    const activeIsOutline = Boolean(activePoly && activePoly.kind === "outline");
    const pointCount = activePoly && activePoly.points ? activePoly.points.length : 0;
    const validSelected = activeIsOutline && selected ? selected.filter(i => i >= 0 && i < pointCount) : [];
    const isEdit = Boolean(editing);
    const isBulk = !editing && validSelected.length > 0;
    const allSelected = pointCount > 0 && validSelected.length === pointCount;
    const showEditBiome = isEdit && Boolean(editingPoly && editingPoly.kind === "outline");

    React.useEffect(() => {
        setCoordX("");
        setCoordZ("");
        fromInputRef.current = false;
        if (drawKind === "ping" && xInputRef.current) {
            xInputRef.current.focus();
        }
    }, [drawKind, drawTargetPolyId]);

    React.useEffect(() => {
        if (!isMarker) return;
        if (fromInputRef.current) {
            fromInputRef.current = false;
            return;
        }
        if (drawPoints.length > 0) {
            setCoordX(String(drawPoints[0].x));
            setCoordZ(String(drawPoints[0].y));
            if (labelRef.current) {
                labelRef.current.focus();
            }
        } else {
            setCoordX("");
            setCoordZ("");
        }
    }, [isMarker, drawPoints]);

    React.useEffect(() => {
        setEditError("");
        if (editing) {
            setBulkBiomeDirty(false);
            setEditX(String(editing.point.x));
            setEditZ(String(editing.point.y));
            setEditLabel(editing.point.label || "");
            setEditBiome(editing.point.biome || "");
        } else {
            setEditX("");
            setEditZ("");
            setEditLabel("");
            if (validSelected.length === 0) {
                setEditBiome(prev => prev === MIXED_BIOME ? "" : prev);
            }
        }
    }, [editing]);

    React.useEffect(() => {
        setEditError("");
        if (editing) return;

        if (validSelected.length === 0) {
            setBulkBiomeDirty(false);
            setEditBiome(prev => prev === MIXED_BIOME ? "" : prev);
            return;
        }

        if (!bulkBiomeDirty && activePoly) {
            const biomes = new Set(validSelected.map(i => activePoly.points[i].biome || ""));
            setEditBiome(biomes.size === 1 ? Array.from(biomes)[0] : MIXED_BIOME);
        }
    }, [selected, activePolyId]);

    function parseCoordValue(raw) {
        const trimmed = String(raw).trim();
        if (trimmed === "" || trimmed === "-" || trimmed === "+" || trimmed === "." || trimmed === "-.") {
            return null;
        }
        const n = Number(trimmed);
        return Number.isFinite(n) ? clampCoord(n) : null;
    }

    const parsedX = parseCoordValue(coordX);
    const parsedZ = parseCoordValue(coordZ);
    const coordsValid = parsedX !== null && parsedZ !== null;

    function syncMarkerCoords(nextX, nextZ) {
        const px = parseCoordValue(nextX);
        const pz = parseCoordValue(nextZ);
        fromInputRef.current = true;
        if (px !== null && pz !== null) {
            onAddDrawPoint(px, pz);
        } else if (drawPoints.length > 0) {
            undoDrawPoint();
        }
    }

    function handleCoordChange(axis, value) {
        const nextX = axis === "x" ? value : coordX;
        const nextZ = axis === "z" ? value : coordZ;
        if (axis === "x") setCoordX(value);
        else setCoordZ(value);
        if (isMarker) {
            syncMarkerCoords(nextX, nextZ);
        }
    }

    function handleFormSubmit(e) {
        e.preventDefault();
        if (drawSaving) return;

        if (isPing) {
            if (!coordsValid || !onSendPing) return;
            onSendPing(parsedX, parsedZ).then((ok) => {
                if (!ok) return;
                setCoordX("");
                setCoordZ("");
                if (xInputRef.current) {
                    xInputRef.current.focus();
                }
            });
            return;
        }

        if (isMarker) {
            if (canFinishDraw) {
                finishDrawing();
            }
            return;
        }

        if (coordsValid) {
            onAddDrawPoint(parsedX, parsedZ);
            setCoordX("");
            setCoordZ("");
            if (xInputRef.current) {
                xInputRef.current.focus();
            }
            return;
        }

        if (coordX === "" && coordZ === "" && canFinishDraw) {
            finishDrawing();
        }
    }

    const canExtendActive = Boolean(
        activePoly &&
        (activePoly.kind === "outline" || activePoly.kind === "track") &&
        activePoly.points &&
        activePoly.points.length > 0
    );

    const lastActiveBiome = canExtendActive
        ? (activePoly.points[activePoly.points.length - 1].biome || "")
        : "";

    const activeName = canExtendActive ? polySummary(activePoly) : "";
    const extendLabel = activeName ? `Extend ${activeName}` : `Extend ${canExtendActive ? activePoly.kind : ""}`;

    let statusTitle = "";
    let statusMeta = "";
    let finishText = "Finish";
    let finishTitle = "";

    if (drawKind) {
        if (isPing) {
            statusTitle = "Ping";
            statusMeta = drawPoints.length > 0 ? `Sent ${drawPoints[0].x}, ${drawPoints[0].y}` : "Click or enter X, Z";
            finishText = drawSaving ? "Sending..." : "Send ping";
            finishTitle = "Send ping at these coordinates (Enter)";
        } else if (isExtending) {
            statusTitle = activeName ? `Extending ${activeName}` : `Extending ${drawKind}`;
            statusMeta = `${drawPoints.length} ${drawPoints.length === 1 ? "new pt" : "new pts"}`;
            finishText = drawSaving ? "Saving..." : "Add points";
            finishTitle = "Save appended points (Double-click map or click)";
        } else if (isMarker) {
            statusTitle = "New marker";
            statusMeta = drawPoints.length > 0 ? `${drawPoints[0].x}, ${drawPoints[0].y}` : "Click or enter X, Z";
            finishText = drawSaving ? "Saving..." : "Save marker";
            finishTitle = "Save marker (Enter)";
        } else if (drawKind === "track") {
            statusTitle = "New track";
            statusMeta = `${drawPoints.length} ${drawPoints.length === 1 ? "pt" : "pts"}`;
            finishText = drawSaving ? "Saving..." : "Finish track";
            finishTitle = "Finish track (Double-click map or click)";
        } else {
            statusTitle = "New outline";
            statusMeta = `${drawPoints.length} ${drawPoints.length === 1 ? "pt" : "pts"}`;
            finishText = drawSaving ? "Saving..." : "Finish outline";
            finishTitle = "Close and save outline (Click first dot, double-click, or click)";
        }
    }

    const parsedEditX = parseCoordValue(editX);
    const parsedEditZ = parseCoordValue(editZ);
    const editCoordsValid = parsedEditX !== null && parsedEditZ !== null;

    function handleEditSubmit(e) {
        e.preventDefault();
        if (editSaving) return;

        if (isBulk) {
            if (editBiome === MIXED_BIOME) return;
            setEditError("");
            setEditSaving(true);
            updateBiome(activePolyId, validSelected, editBiome)
                .then(() => { setSelected([]); })
                .catch(err => { setEditError(err.message || "Could not update biome."); })
                .finally(() => { setEditSaving(false); });
            return;
        }

        if (!editing || !editCoordsValid) return;
        const point = {
            x: String(parsedEditX),
            y: String(parsedEditZ),
            label: editLabel.trim(),
            biome: showEditBiome ? (editBiome === MIXED_BIOME ? "" : editBiome) : (editing.point.biome || ""),
        };

        setEditError("");
        setEditSaving(true);
        update(editing.polyId, editing.index, point)
            .then(() => { setEditing(null); })
            .catch(err => { setEditError(err.message || "Could not save point."); })
            .finally(() => { setEditSaving(false); });
    }

    const isActive = Boolean(drawKind || isEdit || isBulk);
    const bannerError = drawKind ? drawError : editError;

    if (!signedIn) {
        return null;
    }

    return (
        <div id="dock-wrap">
            {isActive && bannerError && (
                <div className="dock-error" role="alert">
                    {bannerError}
                </div>
            )}
            <div className={"dock" + (isActive ? " dock-drawing" : "")} role="toolbar" aria-label="Map tools">
                {drawKind ? [
                    <div key="top" className="dock-row dock-row-top">
                        <div className="dock-status">
                            <KindIcon kind={drawKind} className="dock-icon dock-status-icon" />
                            <span className="dock-status-title">{statusTitle}</span>
                            <span className="dock-status-meta tabular">{statusMeta}</span>
                        </div>
                        {drawKind === "outline" && (
                            <BiomePalette
                                value={drawBiome}
                                onChange={setDrawBiome}
                            />
                        )}
                    </div>,
                    <form key="controls" className="dock-row dock-row-controls" onSubmit={handleFormSubmit}>
                        <div className="dock-inputs">
                            <label className="dock-coord-field" title="X coordinate">
                                <span className="coord-prefix">X</span>
                                <input
                                    ref={xInputRef}
                                    type="number"
                                    inputMode="numeric"
                                    min="-10000"
                                    max="10000"
                                    placeholder="0"
                                    value={coordX}
                                    onChange={(e) => handleCoordChange("x", e.target.value)}
                                />
                            </label>
                            <label className="dock-coord-field" title="Z coordinate">
                                <span className="coord-prefix">Z</span>
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min="-10000"
                                    max="10000"
                                    placeholder="0"
                                    value={coordZ}
                                    onChange={(e) => handleCoordChange("z", e.target.value)}
                                />
                            </label>
                            {!isPing && (
                                <input
                                    ref={labelRef}
                                    className={"dock-label-input" + (isMarker ? " is-marker" : "")}
                                    type="text"
                                    placeholder={isMarker ? "Marker label" : "Label (optional)"}
                                    aria-label={isMarker ? "Marker label" : "Point label (optional)"}
                                    autoComplete="off"
                                    value={drawLabel}
                                    onChange={(e) => setDrawLabel(e.target.value)}
                                />
                            )}
                            {!isMarker && !isPing && (
                                <button
                                    type="submit"
                                    className="btn-ghost dock-add-btn"
                                    disabled={!coordsValid || drawSaving}
                                    title="Add point at these coordinates (Enter)"
                                >
                                    Add
                                </button>
                            )}
                        </div>
                        <div className="dock-divider" aria-hidden="true" />
                        <div className="dock-actions">
                            {!isMarker && !isPing && (
                                <button
                                    type="button"
                                    className="btn-ghost"
                                    disabled={drawPoints.length === 0 || drawSaving}
                                    onClick={undoDrawPoint}
                                    title="Undo last point (Right-click or Backspace)"
                                >
                                    Undo
                                </button>
                            )}
                            <button
                                type={isMarker || isPing ? "submit" : "button"}
                                className="btn-primary"
                                disabled={isPing ? (!coordsValid || drawSaving) : !canFinishDraw}
                                onClick={isMarker || isPing ? undefined : finishDrawing}
                                title={finishTitle}
                            >
                                {finishText}
                            </button>
                            <button
                                type="button"
                                className="btn-ghost"
                                disabled={drawSaving}
                                onClick={cancelDrawing}
                                title={isPing ? "Close ping mode (Esc)" : "Cancel (Esc)"}
                            >
                                {isPing ? "Done" : "Cancel"}
                            </button>
                        </div>
                    </form>,
                ] : isEdit ? [
                    <div key="top" className="dock-row dock-row-top">
                        <div className="dock-status">
                            <KindIcon kind={editingPoly ? editingPoly.kind : "marker"} className="dock-icon dock-status-icon" />
                            <span className="dock-status-title">Edit point</span>
                            <span className="dock-status-meta tabular">{editing.point.x}, {editing.point.y}</span>
                        </div>
                        {showEditBiome && (
                            <BiomePalette
                                value={editBiome}
                                onChange={setEditBiome}
                            />
                        )}
                    </div>,
                    <form key="controls" className="dock-row dock-row-controls" onSubmit={handleEditSubmit}>
                        <div className="dock-inputs">
                            <label className="dock-coord-field" title="X coordinate">
                                <span className="coord-prefix">X</span>
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min="-10000"
                                    max="10000"
                                    placeholder="0"
                                    required
                                    value={editX}
                                    onChange={(e) => setEditX(e.target.value)}
                                />
                            </label>
                            <label className="dock-coord-field" title="Z coordinate">
                                <span className="coord-prefix">Z</span>
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min="-10000"
                                    max="10000"
                                    placeholder="0"
                                    required
                                    value={editZ}
                                    onChange={(e) => setEditZ(e.target.value)}
                                />
                            </label>
                            <input
                                className={"dock-label-input" + (editingPoly && editingPoly.kind === "marker" ? " is-marker" : "")}
                                type="text"
                                placeholder={editingPoly && editingPoly.kind === "marker" ? "Marker label" : "Label (optional)"}
                                aria-label="Label"
                                autoComplete="off"
                                value={editLabel}
                                onChange={(e) => setEditLabel(e.target.value)}
                            />
                        </div>
                        <div className="dock-divider" aria-hidden="true" />
                        <div className="dock-actions">
                            <button
                                type="submit"
                                className="btn-primary"
                                disabled={editSaving || !editCoordsValid}
                                title="Save point changes (Enter)"
                            >
                                {editSaving ? "Saving..." : "Save changes"}
                            </button>
                            <button
                                type="button"
                                className="btn-ghost"
                                disabled={editSaving}
                                onClick={() => setEditing(null)}
                                title="Cancel (Esc)"
                            >
                                Cancel
                            </button>
                        </div>
                    </form>,
                ] : isBulk ? [
                    <div key="top" className="dock-row dock-row-top">
                        <div className="dock-status">
                            <KindIcon kind="outline" className="dock-icon dock-status-icon" />
                            <span className="dock-status-title tabular">{validSelected.length} of {pointCount} selected</span>
                        </div>
                        <button
                            type="button"
                            className="link-btn"
                            disabled={allSelected || editSaving}
                            onClick={() => setSelected(Array.from({ length: pointCount }, (_, i) => i))}
                        >
                            Select all
                        </button>
                    </div>,
                    <form key="controls" className="dock-row dock-row-controls" onSubmit={handleEditSubmit}>
                        <BiomePalette
                            value={editBiome}
                            mixedValue={MIXED_BIOME}
                            onChange={(nextBiome) => {
                                setEditBiome(nextBiome);
                                setBulkBiomeDirty(true);
                            }}
                        />
                        <div className="dock-divider" aria-hidden="true" />
                        <div className="dock-actions">
                            <button
                                type="submit"
                                className="btn-primary"
                                disabled={editSaving || editBiome === MIXED_BIOME}
                            >
                                {editSaving ? "Saving..." : "Apply biome"}
                            </button>
                            <button
                                type="button"
                                className="btn-ghost"
                                disabled={editSaving}
                                onClick={() => setSelected([])}
                                title="Clear selection (Esc)"
                            >
                                Cancel
                            </button>
                        </div>
                    </form>,
                ] : (
                    <div className="dock-tools">
                        <button
                            type="button"
                            className="dock-tool-btn"
                            onClick={() => startDrawing("outline", drawBiome)}
                            title="Create a new coastline or region outline"
                        >
                            <KindIcon kind="outline" className="dock-icon" />
                            <span>Outline</span>
                        </button>
                        <button
                            type="button"
                            className="dock-tool-btn"
                            onClick={() => startDrawing("track", "")}
                            title="Create a new road or sailing track"
                        >
                            <KindIcon kind="track" className="dock-icon" />
                            <span>Track</span>
                        </button>
                        <button
                            type="button"
                            className="dock-tool-btn"
                            onClick={() => startDrawing("marker", "")}
                            title="Place a labeled marker"
                        >
                            <KindIcon kind="marker" className="dock-icon" />
                            <span>Marker</span>
                        </button>
                        <button
                            type="button"
                            className="dock-tool-btn"
                            onClick={() => startDrawing("ping", "")}
                            title="Ping a location on the map for everyone"
                        >
                            <KindIcon kind="ping" className="dock-icon" />
                            <span>Ping</span>
                        </button>
                        {canExtendActive && (
                            <button
                                type="button"
                                className="dock-tool-btn dock-tool-extend"
                                onClick={() => startDrawing(activePoly.kind, activePoly.kind === "outline" ? lastActiveBiome : "", "", activePoly.id)}
                                title={`Append points to active ${activePoly.kind}`}
                            >
                                <svg className="dock-icon" viewBox="0 0 16 16" aria-hidden="true">
                                    <path d="M2 12 L7 8 L11 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                                    <path d="M12.5 3.5 L12.5 8.5 M10 6 L15 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                </svg>
                                <span className="dock-extend-text">{extendLabel}</span>
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
