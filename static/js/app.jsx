const App = () => {
    const [polys, setPolys] = React.useState();
    const [activePolyId, setActivePolyId] = React.useState("");
    const [activePoint, setActivePoint] = React.useState();
    const [pingPoints, setPingPoints] = React.useState([]);
    const [otherPingPoints, setOtherPingPoints] = React.useState([]);
    const [discordOutcome] = React.useState(new URLSearchParams(window.location.search).get("discord"));
    const [bearer, setBearer] = React.useState(() =>
        discordOutcome === "ok" ? null : localStorage.getItem("token"));
    const [session, setSession] = React.useState(null);
    const [authError, setAuthError] = React.useState("");
    const userId = session && session.user ? session.user.id : null;
    const signedIn = Boolean(userId);
    const [isLoading, setIsLoading] = React.useState(true);
    const [users, setUsers] = React.useState();
    const [editing, setEditing] = React.useState(null);
    const [selected, setSelected] = React.useState([]);
    const [lastSelected, setLastSelected] = React.useState(null);
    const [drawKind, setDrawKind] = React.useState("");
    const [drawTargetPolyId, setDrawTargetPolyId] = React.useState("");
    const [drawPoints, setDrawPoints] = React.useState([]);
    const [drawBiome, setDrawBiome] = React.useState("");
    const [drawLabel, setDrawLabel] = React.useState("");
    const [drawError, setDrawError] = React.useState("");
    const [drawSaving, setDrawSaving] = React.useState(false);

    const sidebarOpenKey = "sidebar-open";
    const [sidebarOpen, setSidebarOpen] = React.useState(() => {
        const saved = localStorage.getItem(sidebarOpenKey);
        return saved === null || saved === "true";
    });

    function toggleSidebar() {
        const next = !sidebarOpen;
        localStorage.setItem(sidebarOpenKey, String(next));
        setSidebarOpen(next);
    }

    const cursorTextRef = React.useRef();
    const exportImageRef = React.useRef();
    const focusPolyRef = React.useRef();
    const resetViewRef = React.useRef();
    const pendingSelectPolyRef = React.useRef(null);

    const headers = { "Content-Type": "application/json" };
    if (bearer) {
        headers["Authorization"] = `Bearer ${bearer}`;
    }

    function cancelDrawing() {
        setDrawKind("");
        setDrawTargetPolyId("");
        setDrawPoints([]);
        setDrawLabel("");
        setDrawError("");
        setDrawSaving(false);
    }

    React.useEffect(() => {
        setEditing(prev => (prev && prev.polyId === activePolyId) ? prev : null);
        if (pendingSelectPolyRef.current === activePolyId) {
            pendingSelectPolyRef.current = null;
        } else {
            setSelected([]);
            setLastSelected(null);
        }
        if (drawTargetPolyId && drawTargetPolyId !== activePolyId) {
            cancelDrawing();
        }
    }, [activePolyId, drawTargetPolyId]);

    React.useEffect(() => {
        if (selected.length === 0) {
            setLastSelected(null);
        }
    }, [selected]);

    React.useEffect(() => {
        if (activePolyId && polys && !polys.some(poly => poly.id === activePolyId)) {
            setActivePolyId("");
        }
    }, [polys, activePolyId]);

    React.useEffect(() => {
        if (editing || selected.length > 0) {
            cancelDrawing();
        }
    }, [editing, selected]);

    React.useEffect(() => {
        if (!discordOutcome) return;
        if (discordOutcome === "denied") setAuthError("Your Discord account is not allowed to sign in.");
        if (discordOutcome === "failed") setAuthError("Discord sign-in failed. Please try again.");
        window.history.replaceState(null, "", "/");
    }, []);

    React.useEffect(() => {
        let active = true;
        fetch("/auth/session", { headers }).then(res => {
            if (!res.ok) throw new Error("Could not check sign-in");
            return res.json();
        }).then(status => {
            if (!active) return;
            if (discordOutcome === "ok" && !bearer) {
                if (status.user && status.user.id.startsWith("discord:")) {
                    localStorage.removeItem("token");
                } else {
                    const saved = localStorage.getItem("token");
                    if (saved) setBearer(saved);
                }
            }
            setSession(status);
            if (bearer && !status.user) {
                localStorage.removeItem("token");
                setBearer(null);
                setAuthError("Local token is invalid.");
            }
        }).catch(err => {
            if (active) setAuthError(err.message);
        });
        return () => { active = false; };
    }, [bearer]);

    async function authenticatedFetch(path, options) {
        const response = await fetch(path, options);
        if (response.status === 401) {
            // Some existing permission denials also return 401.
            const check = await fetch("/auth/session", { headers });
            if (check.ok && !(await check.json()).user) {
                localStorage.removeItem("token");
                setBearer(null);
                setSession(current => current ? { ...current, user: null } : null);
                setAuthError("Session expired. Sign in again.");
            }
        }
        return response;
    }

    async function logout() {
        if (session && session.discord) {
            try {
                const response = await fetch("/auth/logout", { method: "POST" });
                if (!response.ok) throw new Error("Could not sign out");
            } catch (_err) {
                setAuthError("Could not sign out. Please try again.");
                return;
            }
        }
        localStorage.removeItem("token");
        setActivePolyId("");
        setActivePoint();
        setBearer(null);
        setSession(current => current ? { ...current, user: null } : null);
        setAuthError("");
    }

    React.useEffect(() => {
        if (signedIn) return;
        setEditing(null);
        setSelected([]);
        setUsers(undefined);
        cancelDrawing();
    }, [signedIn]);

    React.useEffect(() => {
        if (!signedIn) return;
        const stream = new EventSource("/events?stream=points");
        const timers = new Set();
        stream.addEventListener("ping", e => {
            const message = JSON.parse(e.data);
            setOtherPingPoints(prev => [...prev.slice(-20), message]);
            const timer = setTimeout(() => {
                timers.delete(timer);
                setOtherPingPoints(prev => prev.filter(point =>
                    point.point.x !== message.point.x || point.point.y !== message.point.y));
            }, 300000);
            timers.add(timer);
        });
        return () => {
            stream.close();
            timers.forEach(timer => clearTimeout(timer));
            setOtherPingPoints([]);
        };
    }, [signedIn]);

    function handleLoginSubmit(e) {
        e.preventDefault();

        const data = new FormData(e.target);
        const token = data.get("token");

        if (token) {
            setAuthError("");
            setSession(current => current ? { ...current, user: null } : null);
            localStorage.setItem("token", token.trim());
            setBearer(token.trim());
        }
    }

    React.useEffect(() => {
        if (!signedIn) return;

        let active = true;
        authenticatedFetch("/users", { headers }).then(res => {
            if (!res.ok) throw new Error("Could not load users");
            return res.json();
        }).then(json => {
            if (active) setUsers(json);
        }).catch(err => {
            if (active) setAuthError(err.message);
        });
        return () => { active = false; };
    }, [userId]);

    React.useEffect(() => {
        fetch("/polys").then(res => {
            if (!res.ok) {
                throw new Error(res.statusText, res.body);
            }
            return res.json();
        }).then(json => {
            const nonEmpty = (json || []).filter(poly => poly.points && poly.points.length > 0);
            setPolys(nonEmpty);

            setTimeout(function () {
                setIsLoading(false);
            }, 150);
        });
    }, []);

    function append(pointOrPoints, targetPolyId) {
        const polyId = targetPolyId || activePolyId;
        const pts = Array.isArray(pointOrPoints) ? pointOrPoints : [pointOrPoints];
        return authenticatedFetch(`/points/${polyId}`, { body: JSON.stringify(pts), method: "PUT", headers: headers })
            .then(res => {
                if (res.status === 401 || res.status === 403) {
                    throw new Error("Not allowed to add points to this feature.");
                }
                if (!res.ok) {
                    throw new Error(res.statusText || "Failed to add points");
                }

                setPolys(prev => (prev || []).map(poly => {
                    if (poly.id !== polyId) return poly;
                    return Object.assign({}, poly, { points: poly.points.concat(pts) });
                }));
            });
    }

    function create(point, kind) {
        let update = {
            kind: kind,
            points: Array.isArray(point) ? point : [point],
        };

        return authenticatedFetch("/poly", { body: JSON.stringify(update), method: "POST", headers: headers })
            .then(res => {
                if (!res.ok) {
                    throw new Error(res.statusText || "Failed to create feature");
                }
                return res.json();
            }).then(json => {
                update.id = json.id;
                update.userId = userId;
                update.created = json.created || new Date().toISOString();
                setPolys(prev => [...(prev || []), update]);
                setActivePolyId(json.id);
            });
    }

    function update(polyId, index, point) {
        return authenticatedFetch(`/point/${polyId}/${index}`, { body: JSON.stringify(point), method: "PUT", headers: headers })
            .then(res => {
                if (res.status === 403) {
                    throw new Error("Not allowed to edit this item.");
                }
                if (!res.ok) {
                    throw new Error(res.statusText || "Failed to update point");
                }

                return res.json();
            }).then(saved => {
                setPolys(prev => prev.map(poly => {
                    if (poly.id !== polyId) return poly;
                    const points = [...poly.points];
                    points[index] = saved;
                    return Object.assign({}, poly, { points: points });
                }));
                setActivePoint(Object.assign({}, saved, { polyId: polyId, index: index }));
                return saved;
            });
    }

    function updateBiome(polyId, offsets, biome) {
        return authenticatedFetch(`/points/${polyId}/biome`, {
            body: JSON.stringify({ offsets: offsets, biome: biome }),
            method: "PATCH",
            headers: headers,
        }).then(res => {
            if (res.status === 403) {
                throw new Error("Not allowed to edit this item.");
            }
            if (!res.ok) {
                throw new Error(res.statusText || "Failed to update biome");
            }

            return res.json();
        }).then(points => {
            setPolys(prev => prev.map(poly => {
                if (poly.id !== polyId) return poly;
                return Object.assign({}, poly, { points: points });
            }));
            if (editing && editing.polyId === polyId && offsets.indexOf(editing.index) !== -1) {
                setEditing(prev => prev ? Object.assign({}, prev, { point: points[prev.index] }) : null);
            }
            return points;
        });
    }

    function remove(p, i) {
        return authenticatedFetch(`/point/${p}/${i}`, { method: "DELETE", headers: headers })
            .then(res => {
                if (!res.ok) {
                    throw new Error(res.statusText, res.body);
                }

                if (editing && editing.polyId === p) {
                    setEditing(null);
                }
                if (activePolyId === p) {
                    setSelected([]);
                }
                setPolys(prev => (prev || []).reduce((acc, poly) => {
                    if (poly.id !== p) {
                        acc.push(poly);
                        return acc;
                    }
                    const points = poly.points.filter((_, idx) => idx !== i);
                    if (points.length > 0) {
                        acc.push(Object.assign({}, poly, { points: points }));
                    }
                    return acc;
                }, []));
            });
    }

    let userCache = {};
    function getUser(id) {
        if (users === undefined) {
            return;
        }
        if (id in userCache) {
            return userCache[id];
        }

        let filtered = users.filter(user => user.id === id);
        userCache[id] = filtered;

        return filtered;
    }

    function toggleSelect(polyId, index, shiftKey) {
        const samePoly = polyId === activePolyId;
        const anchor = samePoly
            ? (lastSelected !== null
                ? lastSelected
                : (editing && editing.polyId === polyId
                    ? editing.index
                    : (activePoint && activePoint.polyId === polyId ? activePoint.index : null)))
            : null;
        if (editing) {
            setEditing(null);
        }
        if (activePoint !== undefined) {
            setActivePoint(undefined);
        }
        if (!samePoly) {
            pendingSelectPolyRef.current = polyId;
            setActivePolyId(polyId);
            setSelected([index]);
            setLastSelected(index);
            return;
        }
        setSelected(prev => {
            const next = new Set(prev);
            const add = !next.has(index);
            if (shiftKey && anchor !== null) {
                const start = Math.min(anchor, index);
                const end = Math.max(anchor, index);
                for (let idx = start; idx <= end; idx++) {
                    if (add) {
                        next.add(idx);
                    } else {
                        next.delete(idx);
                    }
                }
            } else if (add) {
                next.add(index);
            } else {
                next.delete(index);
            }
            return Array.from(next);
        });
        setLastSelected(index);
    }

    function handleSelectPoint(polyId, index, point, shiftKey) {
        const targetPoly = polys ? polys.find(poly => poly.id === polyId) : null;
        const isOutline = Boolean(targetPoly && targetPoly.kind === "outline");
        const selectingOnPoly = isOutline && polyId === activePolyId && selected.length > 0;
        if (signedIn && isOutline && (shiftKey || selectingOnPoly)) {
            toggleSelect(polyId, index, Boolean(shiftKey));
            return;
        }
        setActivePoint(Object.assign({}, point, { polyId: polyId, index: index }));
        if (signedIn) {
            setActivePolyId(polyId);
            setLastSelected(isOutline ? index : null);
        }
    }

    function handleEditPoint(polyId, index, point) {
        if (!signedIn) return;
        cancelDrawing();
        setSelected([]);
        setActivePolyId(polyId);
        setActivePoint(Object.assign({}, point, { polyId: polyId, index: index }));
        setEditing({ polyId: polyId, index: index, point: point });
    }

    function startDrawing(kind, biome, label, targetPolyId) {
        const nextKind = kind || "outline";
        setEditing(null);
        setSelected([]);
        setDrawError("");
        setDrawPoints([]);
        setDrawBiome(nextKind === "outline" ? (biome || "") : "");
        setDrawLabel(label || "");
        setDrawTargetPolyId(targetPolyId || "");
        setDrawSaving(false);
        setDrawKind(nextKind);
    }

    function sendPing(x, y, zoomTo) {
        if (drawSaving) return Promise.resolve(false);
        const point = {
            x: String(clampCoord(Number(x))),
            y: String(clampCoord(Number(y))),
        };
        setDrawSaving(true);
        setDrawError("");
        return authenticatedFetch("/ping", {
            method: "PUT",
            headers: headers,
            body: JSON.stringify([point]),
        }).then(res => {
            if (!res.ok) {
                throw new Error(res.statusText || "Could not send ping.");
            }
            setDrawPoints([point]);
            if (zoomTo) {
                setActivePoint(point);
            }
            setPingPoints(previous => [
                ...previous.slice(-4),
                point,
            ]);
            return true;
        }).catch(err => {
            setDrawError((err && err.message) || "Could not send ping.");
            return false;
        }).finally(() => {
            setDrawSaving(false);
        });
    }

    function addDrawPoint(x, y) {
        if (drawKind === "ping") {
            sendPing(x, y, false);
            return;
        }
        const sx = String(x);
        const sy = String(y);
        const ptBiome = drawKind === "outline" ? drawBiome : "";
        setDrawError("");
        if (drawKind === "marker") {
            setDrawPoints([{ x: sx, y: sy, biome: "" }]);
            return;
        }
        const ptLabel = drawLabel.trim();
        setDrawPoints(prev => {
            const last = prev[prev.length - 1];
            if (last && last.x === sx && last.y === sy) return prev;
            const nextPt = { x: sx, y: sy, biome: ptBiome };
            if (ptLabel) nextPt.label = ptLabel;
            return [...prev, nextPt];
        });
        if (ptLabel) {
            setDrawLabel("");
        }
    }

    function undoDrawPoint() {
        setDrawError("");
        setDrawPoints(prev => prev.slice(0, -1));
    }

    const canFinishDraw = !drawSaving && (
        (drawTargetPolyId && drawPoints.length >= 1) ||
        (!drawTargetPolyId && drawKind === "marker" && drawPoints.length >= 1 && drawLabel.trim().length > 0) ||
        (!drawTargetPolyId && (drawKind === "outline" || drawKind === "track") && drawPoints.length >= 1)
    );

    function finishDrawing() {
        if (!canFinishDraw) return;
        setDrawSaving(true);
        setDrawError("");

        const kind = drawKind;
        const targetId = drawTargetPolyId;
        const isOutline = kind === "outline";

        if (targetId) {
            const pts = drawPoints.map(pt => {
                const nextPt = {
                    x: pt.x,
                    y: pt.y,
                    biome: isOutline ? (pt.biome !== undefined ? pt.biome : drawBiome) : "",
                };
                if (pt.label) nextPt.label = pt.label;
                return nextPt;
            });
            append(pts, targetId)
                .then(() => {
                    cancelDrawing();
                })
                .catch(err => {
                    setDrawSaving(false);
                    setDrawError(err.message || ("Could not extend " + kind + "."));
                });
            return;
        }

        let pts;
        if (kind === "marker") {
            pts = [{
                x: drawPoints[0].x,
                y: drawPoints[0].y,
                label: drawLabel.trim(),
                biome: "",
            }];
        } else {
            pts = drawPoints.map(pt => {
                const nextPt = {
                    x: pt.x,
                    y: pt.y,
                    biome: isOutline ? (pt.biome !== undefined ? pt.biome : drawBiome) : "",
                };
                if (pt.label) nextPt.label = pt.label;
                return nextPt;
            });
            if (isOutline && pts.length >= 3) {
                const first = pts[0];
                const last = pts[pts.length - 1];
                if (first.x !== last.x || first.y !== last.y) {
                    pts.push({ x: first.x, y: first.y, biome: drawBiome });
                }
            }
        }

        create(pts, kind)
            .then(() => {
                cancelDrawing();
            })
            .catch(err => {
                setDrawSaving(false);
                setDrawError(err.message || ("Could not save " + kind + "."));
            });
    }

    React.useEffect(() => {
        if (!drawKind) return;

        function onKeyDown(e) {
            if (e.key === "Escape") {
                e.preventDefault();
                cancelDrawing();
                return;
            }

            const tag = e.target && e.target.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON") {
                return;
            }

            if (drawKind === "ping") return;

            if (e.key === "Backspace" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")) {
                e.preventDefault();
                undoDrawPoint();
            } else if (e.key === "Enter" && canFinishDraw) {
                e.preventDefault();
                finishDrawing();
            }
        }

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [drawKind, drawTargetPolyId, drawPoints, drawBiome, drawLabel, drawSaving]);

    const activePoly = polys ? polys.find(poly => poly.id === activePolyId) : null;

    function clearSelection() {
        if (selected.length > 0) setSelected([]);
        if (activePoint !== undefined) setActivePoint(undefined);
        if (activePolyId) setActivePolyId("");
    }

    React.useEffect(() => {
        if (drawKind || (!editing && selected.length === 0 && activePoint === undefined && !activePolyId)) return;

        function onEscape(e) {
            if (e.key !== "Escape") return;
            e.preventDefault();
            if (editing) {
                setEditing(null);
            } else {
                clearSelection();
            }
        }

        window.addEventListener("keydown", onEscape);
        return () => window.removeEventListener("keydown", onEscape);
    }, [drawKind, editing, selected, activePoint, activePolyId]);

    const polyListProps = {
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
        onToggleSelect: toggleSelect,
        onFocusPoly: (poly) => {
            if (focusPolyRef.current) focusPolyRef.current(poly);
        },
    };

    const sidebarProps = {
        sidebarOpen,
        toggleSidebar,
        polys,
        setActivePolyId,
        setActivePoint,
    };

    const dockProps = {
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
        onAddDrawPoint: addDrawPoint,
        onSendPing: (x, y) => sendPing(x, y, true),
        undoDrawPoint,
        finishDrawing,
        cancelDrawing,
    };

    return (
        <div id="shell" className={signedIn && sidebarOpen ? "has-sidebar-open" : ""}>
            <Cartograph
                polys={polys}
                activePolyId={activePolyId}
                activePoint={activePoint}
                selected={selected}
                pingPoints={pingPoints}
                otherPingPoints={otherPingPoints}
                getUser={getUser}
                onSelectPoint={handleSelectPoint}
                onEditPoint={signedIn ? handleEditPoint : undefined}
                onClearSelection={() => {
                    if (editing) return;
                    clearSelection();
                }}
                drawKind={drawKind}
                drawTargetPolyId={drawTargetPolyId}
                drawPoints={drawPoints}
                drawBiome={drawBiome}
                drawLabel={drawLabel}
                onAddDrawPoint={addDrawPoint}
                onUndoDrawPoint={undoDrawPoint}
                onFinishDraw={finishDrawing}
                cursorTextRef={cursorTextRef}
                exportImageRef={exportImageRef}
                focusPolyRef={focusPolyRef}
                resetViewRef={resetViewRef}
            />

            <div id="topbar" role="toolbar" aria-label="Chart actions">
                <button
                    type="button"
                    className="topbar-btn"
                    onClick={() => { if (exportImageRef.current) exportImageRef.current(); }}
                    title="Export map as PNG"
                >
                    <svg className="topbar-icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M8 2.5 L8 10 M5 7.5 L8 10.5 L11 7.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M3 12.5 L13 12.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                    </svg>
                    <span>Export PNG</span>
                </button>
                {signedIn && (
                    <button type="button" className="topbar-btn topbar-signout" onClick={logout}>
                        Sign out
                    </button>
                )}
            </div>

            {signedIn && (
                <Sidebar {...sidebarProps}>
                    <PolyList polys={polys} {...polyListProps} />
                </Sidebar>
            )}

            <DrawDock {...dockProps} />

            <div id="corner-nav">
                <Compass onReset={() => { if (resetViewRef.current) resetViewRef.current(); }} />
                <div id="cursor-coords" className="tabular" title="Cursor coordinates (X, Z)" aria-label="Cursor coordinates">
                    <span ref={cursorTextRef}>X, Z</span>
                </div>
            </div>

            {!signedIn && (
                <div id="login">
                    <div className="login-header">
                        <div className="brand-wordmark">Kort</div>
                        <p className="login-subtitle">Valheim nomap cartography</p>
                    </div>
                    {session && session.discord && (
                        <a className="discord-btn" href="/auth/discord/login">Sign in with Discord</a>
                    )}
                    <form id="loginform" onSubmit={handleLoginSubmit}>
                        <label htmlFor="token" className="field-label">Access token</label>
                        <div className="login-row">
                            <input id="token" name="token" type="text" placeholder="Paste token" autoComplete="off" />
                            <button type="submit" className="btn-primary">Sign in</button>
                        </div>
                    </form>
                </div>
            )}

            {authError && <p id="auth-error" role="alert">{authError}</p>}
            {isLoading && <div id="loading"><span className="loader"></span></div>}
        </div>
    );
};
