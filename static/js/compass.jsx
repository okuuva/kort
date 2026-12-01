const Compass = ({ onReset }) => {
    return (
        <button
            id="compass"
            type="button"
            onClick={onReset}
            title="Reset view to (0, 0)"
            aria-label="Reset view to world origin (0, 0)"
        >
            <img src="/images/compass.png" alt="" />
        </button>
    );
};
