import HanziWriter from "hanzi-writer";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadStrokeData, type StrokeCharacterData } from "../../lib/strokeData";
import "./StrokeOrderPanel.css";

const writerSize = 112;
const writerPadding = 10;
const stepTileSize = 36;
const stepTransform = HanziWriter.getScalingTransform(stepTileSize, stepTileSize, 3).transform;

type LoadState =
  | { status: "loading"; char: string }
  | { status: "missing"; char: string }
  | { status: "error"; char: string }
  | { status: "ready"; char: string; data: StrokeCharacterData };

const prefersReducedMotion = () =>
  typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function StrokeOrderItem({ char, order }: { char: string; order?: number }) {
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading", char });
  const [retryToken, setRetryToken] = useState(0);
  const [slowMode, setSlowMode] = useState(false);
  const [userPaused, setUserPaused] = useState(() => prefersReducedMotion());
  const [focusedStroke, setFocusedStroke] = useState<number | null>(null);
  const [isVisible, setIsVisible] = useState(true);
  const [replayToken, setReplayToken] = useState(0);

  const itemRef = useRef<HTMLDivElement>(null);
  const writerTargetRef = useRef<HTMLDivElement>(null);
  const writerRef = useRef<HanziWriter | null>(null);
  const loopStartedRef = useRef(false);

  useEffect(() => {
    setFocusedStroke(null);
    setUserPaused(prefersReducedMotion());
  }, [char]);

  useEffect(() => {
    const node = itemRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        setIsVisible(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadState({ status: "loading", char });

    loadStrokeData(char)
      .then((data) => {
        if (cancelled) return;
        setLoadState(data ? { status: "ready", char, data } : { status: "missing", char });
      })
      .catch(() => {
        if (cancelled) return;
        setLoadState({ status: "error", char });
      });

    return () => {
      cancelled = true;
    };
  }, [char, retryToken]);

  const readyData = loadState.status === "ready" && loadState.char === char ? loadState.data : null;

  useEffect(() => {
    const container = writerTargetRef.current;
    if (!container || !readyData) return;

    container.innerHTML = "";
    const writer = HanziWriter.create(container, char, {
      width: writerSize,
      height: writerSize,
      padding: writerPadding,
      showOutline: true,
      showCharacter: true,
      strokeColor: "#273148",
      outlineColor: "#eadfd8",
      highlightColor: "#db6267",
      strokeAnimationSpeed: slowMode ? 0.55 : 1,
      strokeHighlightSpeed: slowMode ? 0.8 : 1.3,
      delayBetweenStrokes: slowMode ? 420 : 250,
      delayBetweenLoops: slowMode ? 1800 : 1500,
      charDataLoader: (_char, onLoad) => {
        onLoad(readyData);
      },
    });
    writerRef.current = writer;
    loopStartedRef.current = false;

    return () => {
      writerRef.current = null;
      loopStartedRef.current = false;
      writer._renderState?.cancelAll();
      writer._hanziWriterRenderer?.destroy();
      container.innerHTML = "";
    };
  }, [readyData, char, slowMode, replayToken]);

  useEffect(() => {
    const writer = writerRef.current;
    if (!writer || !readyData) return;

    if (focusedStroke !== null) {
      return;
    }

    if (userPaused || !isVisible) {
      if (loopStartedRef.current) {
        void writer.pauseAnimation();
      }
      return;
    }

    if (!loopStartedRef.current) {
      loopStartedRef.current = true;
      void writer.loopCharacterAnimation();
    } else {
      void writer.resumeAnimation();
    }
  }, [userPaused, isVisible, focusedStroke, readyData, slowMode, replayToken]);

  const isLoopPlaying = !userPaused && focusedStroke === null;

  const handleTogglePlay = () => {
    if (!writerRef.current) return;

    if (focusedStroke !== null) {
      setFocusedStroke(null);
      setUserPaused(false);
      return;
    }

    setUserPaused((paused) => !paused);
  };

  const handleReplay = () => {
    setFocusedStroke(null);
    setUserPaused(false);
    setReplayToken((token) => token + 1);
  };

  const handleStepClick = (strokeIndex: number) => {
    const writer = writerRef.current;
    if (!writer) return;
    loopStartedRef.current = false;
    setFocusedStroke(strokeIndex);
    setUserPaused(true);
    writer._renderState?.cancelAll();
    void writer.showCharacter({ duration: 0 });
    void writer.highlightStroke(strokeIndex);
  };

  const handleToggleSpeed = () => {
    setFocusedStroke(null);
    setUserPaused(false);
    setSlowMode((current) => !current);
  };

  return (
    <div className="stroke-order-item" ref={itemRef} aria-label={`错字“${char}”的笔顺`}>
      <div className="stroke-item-header">
        <span className="stroke-char-pill">
          {order ? <sup aria-hidden="true">{order}</sup> : null}
          {char}
        </span>
        {readyData ? (
          <span className="stroke-count-badge">共 {readyData.strokes.length} 画</span>
        ) : null}
      </div>

      <div className="stroke-order-body">
        <div className="stroke-stage-column">
          <div
            className={`stroke-tianzi-box ${readyData ? "is-interactive" : ""}`}
            role={readyData ? "button" : undefined}
            tabIndex={readyData ? 0 : undefined}
            aria-label={readyData ? `${char} 笔顺动画，点击${isLoopPlaying ? "暂停" : "播放"}` : `${char} 笔顺`}
            onClick={readyData ? handleTogglePlay : undefined}
            onKeyDown={readyData ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handleTogglePlay();
              }
            } : undefined}
          >
            <svg className="stroke-tianzi-grid" viewBox={`0 0 ${writerSize} ${writerSize}`} aria-hidden="true">
              <line x1={writerSize / 2} y1="0" x2={writerSize / 2} y2={writerSize} />
              <line x1="0" y1={writerSize / 2} x2={writerSize} y2={writerSize / 2} />
            </svg>
            {readyData ? (
              <div className="stroke-writer-canvas" ref={writerTargetRef} />
            ) : (
              <span className={`stroke-fallback-char ${loadState.status === "loading" ? "is-loading" : ""}`}>
                {char}
              </span>
            )}
          </div>

          {readyData ? (
            <div className="stroke-controls">
              <button type="button" className="stroke-control-button" onClick={handleTogglePlay}>
                {isLoopPlaying ? <><Pause size={12} />暂停</> : <><Play size={12} />播放</>}
              </button>
              <button type="button" className="stroke-control-button" onClick={handleReplay} aria-label={`重新播放“${char}”的笔顺`}>
                <RotateCcw size={12} />重播
              </button>
              <button
                type="button"
                className="stroke-control-button"
                aria-pressed={slowMode}
                onClick={handleToggleSpeed}
              >
                {slowMode ? "慢速" : "常速"}
              </button>
            </div>
          ) : null}
        </div>

        <div className="stroke-steps-column">
          {loadState.status === "loading" ? (
            <p className="stroke-status-note">正在加载“{char}”的笔顺…</p>
          ) : loadState.status === "missing" ? (
            <p className="stroke-status-note">暂未收录“{char}”的笔顺动画，请对照上方楷体字形抄写。</p>
          ) : loadState.status === "error" ? (
            <div className="stroke-status-error">
              <p className="stroke-status-note">笔顺数据加载失败，请重试。</p>
              <button type="button" className="stroke-control-button" onClick={() => setRetryToken((token) => token + 1)}>
                重新加载
              </button>
            </div>
          ) : readyData ? (
            <>
              <div className="stroke-steps-hint">
                <span>{focusedStroke !== null ? `已高亮第 ${focusedStroke + 1} 笔` : "点击任意一步可高亮该笔"}</span>
              </div>
              <div className="stroke-steps-grid" role="list" aria-label={`${char} 分步笔顺，共 ${readyData.strokes.length} 画`}>
                {readyData.strokes.map((_, stepIndex) => {
                  const isFocused = focusedStroke === stepIndex;
                  return (
                    <button
                      key={stepIndex}
                      type="button"
                      role="listitem"
                      className={`stroke-step-tile ${isFocused ? "is-focused" : ""}`}
                      aria-label={`第 ${stepIndex + 1} 笔`}
                      aria-pressed={isFocused}
                      onClick={() => handleStepClick(stepIndex)}
                    >
                      <span className="stroke-step-index" aria-hidden="true">{stepIndex + 1}</span>
                      <svg viewBox={`0 0 ${stepTileSize} ${stepTileSize}`} aria-hidden="true">
                        <line className="stroke-step-guide" x1={stepTileSize / 2} y1="0" x2={stepTileSize / 2} y2={stepTileSize} />
                        <line className="stroke-step-guide" x1="0" y1={stepTileSize / 2} x2={stepTileSize} y2={stepTileSize / 2} />
                        <g transform={stepTransform}>
                          {readyData.strokes.slice(0, stepIndex + 1).map((pathData, pathIndex) => (
                            <path
                              key={pathIndex}
                              d={pathData}
                              fill={pathIndex === stepIndex ? "#db6267" : "#273148"}
                            />
                          ))}
                        </g>
                      </svg>
                    </button>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function StrokeOrderPanel({ chars }: { chars: string[] }) {
  const uniqueChars = useMemo(() => Array.from(new Set(chars)), [chars]);
  if (uniqueChars.length === 0) return null;

  return (
    <div className="stroke-order-panel" aria-label="错字笔顺">
      <div className="stroke-order-header">
        <span className="stroke-order-title">错字笔顺</span>
      </div>
      <div className="stroke-order-list">
        {uniqueChars.map((char, index) => (
          <StrokeOrderItem
            key={char}
            char={char}
            order={uniqueChars.length > 1 ? index + 1 : undefined}
          />
        ))}
      </div>
    </div>
  );
}
