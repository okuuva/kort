const Sidebar = ({
    children,
    sidebarOpen,
    toggleSidebar,
    polys,
    setActivePolyId,
    setActivePoint,
}) => {
    function handleSearchSubmit(e) {
        e.preventDefault();
        const form = e.target;
        const q = (form.searchbox.value || "").trim().toLowerCase();
        if (!q || !polys) return;
        for (let p = 0; p < polys.length; p++) {
            const poly = polys[p];
            if (!poly.points) continue;
            for (let idx = 0; idx < poly.points.length; idx++) {
                const point = poly.points[idx];
                if (point.label && point.label.toLowerCase().includes(q)) {
                    if (setActivePolyId) {
                        setActivePolyId(poly.id);
                    }
                    setActivePoint(Object.assign({}, point, { polyId: poly.id, index: idx }));
                    return;
                }
            }
        }
    }

    return (
        <aside id="sidebar" className={sidebarOpen ? "sidebar-open" : "sidebar-closed"} aria-label="Chart ledger">
            <button
                type="button"
                id="sidebarshrink"
                onClick={toggleSidebar}
                aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
                title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            >
                {sidebarOpen ? "«" : "»"}
            </button>

            <div className="sidebar-body thinscroll">
                <div className="sidebar-header">
                    <div className="brand-wordmark">Kort</div>
                    <span className="brand-caption">Chart ledger</span>
                </div>

                <div id="search">
                    <form id="searchform" onSubmit={handleSearchSubmit}>
                        <input
                            type="text"
                            id="searchbox"
                            name="searchbox"
                            placeholder="Search markers..."
                            aria-label="Search markers"
                            autoComplete="off"
                        />
                    </form>
                </div>

                {children}
            </div>
        </aside>
    );
};
