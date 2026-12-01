const Sidebar = ({
    children,
    sidebarOpen,
    toggleSidebar,
    polys,
    setActivePolyId,
    setActivePoint,
}) => {
    const [searchQuery, setSearchQuery] = React.useState("");
    const [searchIdx, setSearchIdx] = React.useState(0);

    function getSearchMatches(query) {
        const q = query.trim().toLowerCase();
        if (!q || !polys) return [];
        const matches = [];
        polys.forEach(poly => {
            if (!poly.points) return;
            poly.points.forEach((point, idx) => {
                if (point.label && point.label.toLowerCase().includes(q)) {
                    matches.push(Object.assign({}, point, { polyId: poly.id, index: idx }));
                }
            });
        });
        return matches;
    }

    const searchMatches = searchQuery.trim().length > 0 ? getSearchMatches(searchQuery) : [];

    function handleSearchChange(e) {
        setSearchQuery(e.target.value);
        setSearchIdx(0);
    }

    function handleSearchSubmit(e) {
        e.preventDefault();
        if (searchMatches.length === 0) return;
        const idx = searchIdx % searchMatches.length;
        const match = searchMatches[idx];
        if (setActivePolyId && match.polyId) {
            setActivePolyId(match.polyId);
        }
        setActivePoint(match);
        setSearchIdx((idx + 1) % searchMatches.length);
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
                            value={searchQuery}
                            onChange={handleSearchChange}
                        />
                        {searchQuery.trim().length > 0 && (
                            <div className="search-meta">
                                <span className="tabular">
                                    {searchMatches.length === 0
                                        ? "No match"
                                        : `${searchMatches.length} ${searchMatches.length === 1 ? "match" : "matches"}`}
                                </span>
                                <button
                                    type="button"
                                    className="search-clear"
                                    onClick={() => { setSearchQuery(""); setSearchIdx(0); }}
                                    aria-label="Clear search"
                                >
                                    Clear
                                </button>
                            </div>
                        )}
                    </form>
                </div>

                {children}
            </div>
        </aside>
    );
};
