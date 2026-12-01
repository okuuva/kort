const KindIcon = ({ kind, className }) => {
    const cls = className || "kind-icon";
    if (kind === "track") {
        return (
            <svg className={cls} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2 13 L6 8 L10 9 L14 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="2" cy="13" r="1.4" fill="currentColor" />
                <circle cx="14" cy="3" r="1.4" fill="currentColor" />
            </svg>
        );
    }
    if (kind === "marker") {
        return (
            <svg className={cls} viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="6.5" r="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M8 9.5 L8 14.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
        );
    }
    if (kind === "ping") {
        return (
            <svg className={cls} viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="2" fill="currentColor" />
                <circle cx="8" cy="8" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.78" />
                <circle cx="8" cy="8" r="6.8" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.4" />
            </svg>
        );
    }
    return (
        <svg className={cls} viewBox="0 0 16 16" aria-hidden="true">
            <polygon points="3,4 11,2 14,9 8,14 2,11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
            <circle cx="3" cy="4" r="1.4" fill="currentColor" />
            <circle cx="11" cy="2" r="1.4" fill="currentColor" />
            <circle cx="14" cy="9" r="1.4" fill="currentColor" />
        </svg>
    );
};

const BiomeIcon = ({ biome, className }) => {
    const key = biome || "";
    const cls = "biome-icon" + (className ? " " + className : "");
    const style = { color: biomeColor(key) };

    if (key === "meadows") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 13.5 C8 9 8.2 5.5 9.2 2.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                <path d="M6.8 13.5 C6 10 4.8 7.5 2.8 5.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M9.2 13.5 C10 10.5 11.4 8 13.4 6.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M3.5 13.5 L12.5 13.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
        );
    }
    if (key === "forest") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1.5 L12.5 7.5 L10.2 7.5 L13.5 12 L2.5 12 L5.8 7.5 L3.5 7.5 Z" fill="currentColor" stroke="currentColor" strokeWidth="0.6" strokeLinejoin="round" />
                <rect x="7" y="12" width="2" height="2.6" rx="0.5" fill="currentColor" />
            </svg>
        );
    }
    if (key === "swamp") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M5.5 13.5 L5.5 3.5 M10.5 13.5 L10.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                <rect x="4.1" y="3.2" width="2.8" height="5.2" rx="1.4" fill="currentColor" />
                <rect x="9.1" y="5.4" width="2.8" height="4.8" rx="1.4" fill="currentColor" />
                <path d="M2.5 13.5 L13.5 13.5 M5.5 13.5 C4.2 11.8 3.2 10.5 2.5 9.2 M10.5 13.5 C11.8 12 12.8 11 13.5 9.8" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
        );
    }
    if (key === "mountain") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 13.5 L6.5 3 L9.8 9.2 L11.5 6.5 L14.5 13.5 Z" fill="currentColor" stroke="currentColor" strokeWidth="0.7" strokeLinejoin="round" />
            </svg>
        );
    }
    if (key === "ocean") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 6.3 Q3.7 3.8 5.9 6.3 T10.3 6.3 T14.5 6.3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                <path d="M1.5 10.8 Q3.7 8.3 5.9 10.8 T10.3 10.8 T14.5 10.8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
            </svg>
        );
    }
    if (key === "plains") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 14.2 L8 2.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                <path d="M8 5.2 L5.3 3.2 M8 5.2 L10.7 3.2 M8 8.3 L4.8 6.1 M8 8.3 L11.2 6.1 M8 11.4 L4.8 9.2 M8 11.4 L11.2 9.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
        );
    }
    if (key === "mistlands") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="5.2" cy="7.2" r="2.4" fill="currentColor" />
                <circle cx="8.4" cy="5.5" r="3" fill="currentColor" />
                <circle cx="11.5" cy="7.3" r="2.2" fill="currentColor" />
                <rect x="5" y="7" width="6.7" height="2.6" fill="currentColor" />
                <path d="M2.5 11.7 L10.8 11.7 M5.2 14 L13.5 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
        );
    }
    if (key === "north") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1.8 L8 14.2 M2.6 4.9 L13.4 11.1 M13.4 4.9 L2.6 11.1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <path d="M6.5 3.3 L8 4.8 L9.5 3.3 M6.5 12.7 L8 11.2 L9.5 12.7 M3.6 7.1 L5.3 6.5 L4.7 4.8 M12.4 8.9 L10.7 9.5 L11.3 11.2 M11.3 4.8 L10.7 6.5 L12.4 7.1 M4.7 11.2 L5.3 9.5 L3.6 8.9" fill="none" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        );
    }
    if (key === "ashlands") {
        return (
            <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8.4 1.5 C8.8 4.2 12.8 6.4 12.8 10 A4.8 4.8 0 0 1 3.2 10 C3.2 7.5 4.8 5.8 5.5 4.5 C5.6 6 6.4 6.8 6.8 6.8 C6.4 4.6 7.1 2.7 8.4 1.5 Z" fill="currentColor" />
            </svg>
        );
    }
    return (
        <svg className={cls} style={style} viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 1.6 L9.8 6.2 L14.4 8 L9.8 9.8 L8 14.4 L6.2 9.8 L1.6 8 L6.2 6.2 Z" fill="currentColor" stroke="currentColor" strokeWidth="0.6" strokeLinejoin="round" />
        </svg>
    );
};

const BiomePalette = ({ value, onChange, mixedValue }) => {
    const [hovered, setHovered] = React.useState(null);
    const isMixed = Boolean(mixedValue && value === mixedValue);
    const activeName = hovered !== null
        ? biomeLabel(hovered)
        : (isMixed ? "Mixed biomes" : biomeLabel(value));

    return (
        <div className="biome-palette-compact" title="Biome">
            <div className="biome-strip" role="group" aria-label="Biome">
                {biomeOptions.map(opt => {
                    const key = opt[0];
                    const label = opt[1];
                    const isSelected = !isMixed && value === key;
                    return (
                        <button
                            key={key || "general"}
                            type="button"
                            className={"biome-chip" + (isSelected ? " biome-chip-active" : "")}
                            aria-label={label}
                            aria-pressed={isSelected}
                            title={label}
                            onClick={() => onChange(key)}
                            onMouseEnter={() => setHovered(key)}
                            onMouseLeave={() => setHovered(null)}
                            onFocus={() => setHovered(key)}
                            onBlur={() => setHovered(null)}
                        >
                            <BiomeIcon biome={key} className="biome-chip-icon" />
                        </button>
                    );
                })}
            </div>
            <span className="biome-active-name biome-active-compact">{activeName}</span>
        </div>
    );
};
