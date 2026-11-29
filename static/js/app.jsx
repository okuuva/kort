
const authErrors = {
    not_member: "You must be a member of the Discord server to log in",
    cancelled: "Discord login cancelled",
    invalid_state: "Login expired, please try again",
    failed: "Discord login failed",
};

const App = () => {
    const [polys, setPolys] = React.useState();
    const [activePolyId, setActivePolyId] = React.useState("");
    const [activePoint, setActivePoint] = React.useState();
    const [pingPoints, setPingPoints] = React.useState([]);
    const [otherPingPoints, setOtherPingPoints] = React.useState([]);
    const [user, setUser] = React.useState(null);
    const [sessionLoaded, setSessionLoaded] = React.useState(false);
    const [discordAuth, setDiscordAuth] = React.useState(false);
    const [requireAuth, setRequireAuth] = React.useState(false);
    const [isLoading, setIsLoading] = React.useState(true);
    const [users, setUsers] = React.useState();
    const [pointStream, setPointStream] = React.useState();
    const [loginError, setLoginError] = React.useState("");
    const [logoutError, setLogoutError] = React.useState("");

    const userId = user ? user.id : undefined;
    const headers = { "Content-Type": "application/json" };

    function clearAuth(error) {
        localStorage.removeItem("token");
        setUser(null);
        setUsers(undefined);
        setPingPoints([]);
        setOtherPingPoints([]);
        setLogoutError("");
        if (requireAuth) {
            setPolys(undefined);
            setActivePolyId("");
        }
        setLoginError(error || "");
    }

    function handleLogout() {
        setLogoutError("");
        fetch("/logout", { method: "POST" }).then(res => {
            if (!res.ok) {
                throw new Error(res.statusText);
            }
            clearAuth();
        }).catch(() => {
            setLogoutError("Logout failed, please try again");
        });
    }

    React.useEffect(() => {
        localStorage.removeItem("token");

        const params = new URLSearchParams(window.location.search);
        const authErr = params.get("auth_error");
        if (authErr) {
            setLoginError(authErrors[authErr] || authErrors.failed);
            window.history.replaceState({}, "", window.location.pathname);
        }

        let cancelled = false;
        fetch("/session").then(res => {
            if (!res.ok) {
                throw new Error(res.statusText);
            }
            return res.json();
        }).then(json => {
            if (cancelled) return;
            setUser(json.user || null);
            setDiscordAuth(Boolean(json.discord));
            setRequireAuth(Boolean(json.requireAuth));
            setSessionLoaded(true);
        }).catch(err => {
            console.error("failed to load session", err);
            if (!cancelled) {
                setSessionLoaded(true);
                setIsLoading(false);
            }
        });

        return () => { cancelled = true; };
    }, []);

    React.useEffect(() => {
        if (!user) {
            if (pointStream) {
                pointStream.close();
                setPointStream(undefined);
            }
            return;
        }

        if (pointStream === undefined) {
            const stream = new EventSource("/events?stream=points");

            // Ping handler
            stream.addEventListener("ping", (e) => {
                const m = JSON.parse(e.data);

                // Add new point. Keep a max of 20 previous.
                setOtherPingPoints(prev => {
                    return [...prev.slice(-20), m];
                });

                // Clear the point after 90 seconds.
                setTimeout(() => {
                    setOtherPingPoints(prev => {
                        return [...prev.filter((pt) => {
                            return !(pt.point.x === m.point.x && pt.point.y === m.point.y);
                        })];
                    });
                }, 300000);
            });

            setPointStream(stream);
            return
        }
    }, [pointStream, user]);


    function handleLoginSubmit(e) {
        e.preventDefault();
        setLoginError("");

        const data = new FormData(e.target);
        const username = (data.get("username") || "").trim();
        const password = data.get("password") || "";

        if (!username || !password) {
            setLoginError("Username and password required");
            return;
        }

        fetch("/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username: username, password: password }),
        }).then(res => {
            if (res.status === 401) {
                setLoginError("Invalid username or password");
                return;
            }
            if (!res.ok) {
                setLoginError("Login failed");
                return;
            }

            return res.json();
        }).then(json => {
            if (json === undefined) return;
            if (!json || !json.user) {
                setLoginError("Login failed");
                return;
            }

            setUser(json.user);
        }).catch(() => {
            setLoginError("Login failed");
        });
    }

    React.useEffect(() => {
        if (!user) return;

        let cancelled = false;
        fetch("/users", { headers: headers }).then(res => {
            if (res.status === 401) {
                if (!cancelled) {
                    clearAuth("Session invalid, please log in again");
                }
                return;
            }
            if (!res.ok) {
                throw new Error(res.statusText, res.body);
            }

            return res.json();
        }).then(json => {
            if (!cancelled && json) {
                setUsers(json);
            }
        }).catch(err => {
            console.error("failed to load users", err);
        });

        return () => { cancelled = true; };
    }, [user]);

    React.useEffect(() => {
        if (!sessionLoaded) return;
        if (requireAuth && !user) {
            setPolys(undefined);
            setActivePolyId("");
            setIsLoading(false);
            return;
        }

        let cancelled = false;
        fetch("/polys", { headers: headers }).then(res => {
            if (res.status === 401) {
                if (!cancelled) {
                    clearAuth("Session invalid, please log in again");
                    setIsLoading(false);
                }
                return;
            }
            if (!res.ok) {
                throw new Error(res.statusText, res.body);
            }

            return res.json();
        }).then(json => {
            if (cancelled || json === undefined) return;
            setPolys(json);

            if (json.length > 0) {
                let newest = json.reduce((a, b) => { return Number(a.id) > Number(b.id) ? a : b });
                setActivePolyId(newest.id);
            }

            setTimeout(function () {
                setIsLoading(false);
            }, 150);
        }).catch(err => {
            console.error("failed to load polys", err);
            if (!cancelled) {
                setIsLoading(false);
            }
        });

        return () => { cancelled = true; };
    }, [sessionLoaded, user, requireAuth]);

    function append(point) {
        return fetch(`/points/${activePolyId}`, { body: JSON.stringify([point]), method: "PUT", headers: headers })
            .then(res => {
                if (res.status === 401) {
                    clearAuth("Session invalid, please log in again");
                    throw new Error(res.statusText, res.body);
                }
                if (!res.ok) {
                    throw new Error(res.statusText, res.body);
                }

                setPolys(prev => {
                    let active = prev.find(poly => poly.id === activePolyId)
                    active.points.push(point);
                    return [...prev];
                });
            });
    }

    function create(point, kind) {
        let update = {
            kind: kind,
            points: [point],
        };

        return fetch("/poly", { body: JSON.stringify(update), method: "POST", headers: headers }
        ).then(res => {
            if (res.status === 401) {
                clearAuth("Session invalid, please log in again");
                throw new Error(res.statusText, res.body);
            }
            if (!res.ok) {
                throw new Error(res.statusText, res.body);
            }

            return res.json();
        }).then(json => {
            update.id = json.id;
            update.userId = userId;
            setPolys([...polys, update]);
            setActivePolyId(json.id);
        });
    }

    function remove(p, i) {
        return fetch(`/point/${p}/${i}`, { method: "DELETE", headers: headers })
            .then(res => {
                if (res.status === 401) {
                    clearAuth("Session invalid, please log in again");
                    throw new Error(res.statusText, res.body);
                }
                if (!res.ok) {
                    throw new Error(res.statusText, res.body);
                }

                setPolys(prev => {
                    let active = prev.find(poly => poly.id === activePolyId)
                    active.points.splice(i, 1);
                    return [...prev];
                });
            });
    }

    let userCache = {};
    function getUser(id) {
        if (users === undefined) {
            return
        }
        if (id in userCache) {
            return userCache[id];
        }

        let filtered = users.filter(user => user.id === id);
        userCache[id] = filtered;

        return filtered;
    }

    const polyListProps = {
        activePolyId,
        setActivePolyId,
        activePoint,
        setActivePoint,
        getUser,
        remove,
    }

    const sidebarProps = {
        create,
        append,
        polys,
        activePolyId,
        setActivePoint,
    }

    const pingProps = {
        setActivePoint,
        setPingPoints,
        pingPoints,
        headers,
    }

    return (
        <div>
            <Cartograph polys={polys} activePoint={activePoint} pingPoints={pingPoints} otherPingPoints={otherPingPoints} getUser={getUser} />
            {user && <button type="button" id="logout" title="Log out" onClick={handleLogout}>Logout</button>}
            {user && logoutError && <div id="logouterror">{logoutError}</div>}
            <Compass />
            {user && <Ping {...pingProps} />}
            {user && <Sidebar {...sidebarProps}>
                <PolyList polys={polys} {...polyListProps} />
            </Sidebar>}
            {sessionLoaded && !user &&
                <div id="login">
                    {discordAuth ? (
                        <a id="discord-login" href="/auth/discord">Login with Discord</a>
                    ) : (
                        <form id="loginform" onSubmit={handleLoginSubmit}>
                            <label htmlFor="username">Username</label>
                            <input id="username" name="username" type="text" autoComplete="username" />
                            <label htmlFor="password">Password</label>
                            <input id="password" name="password" type="password" autoComplete="current-password" />
                            <input type="submit" value="Login" />
                        </form>
                    )}
                    {loginError && <div id="loginerror">{loginError}</div>}
                </div>}
            {isLoading && <div id="loading"><span className="loader"></span></div>}
        </div>
    )
}
