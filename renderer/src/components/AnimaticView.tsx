import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  DownloadSimple,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from '@phosphor-icons/react';
import '../animatic.css';

export interface AnimaticShot {
  id: string;
  startFrame: number;
  endFrame: number;
  shotSize?: string;
  cameraMove?: string;
}

export interface AnimaticProject {
  name: string;
  fpsNum: number;
  fpsDen: number;
  shots: AnimaticShot[];
}

export interface AnimaticExportOptions {
  width: number;
  height: number;
  fps: number;
  includeAudio: boolean;
}

interface TimelineClip {
  shot: AnimaticShot;
  index: number;
  start: number;
  end: number;
  sourceStart: number;
  sourceEnd: number;
}

interface Props {
  project: AnimaticProject;
  mediaUrl: string;
  frameUrl: (shot: AnimaticShot) => string;
  exporting: boolean;
  exportProgress: number | null;
  onBack: () => void;
  onOpenShot: (id: string) => void;
  onExport: (options: AnimaticExportOptions) => Promise<void>;
}

function timecode(seconds: number) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export default function AnimaticView({
  project,
  mediaUrl,
  frameUrl,
  exporting,
  exportProgress,
  onBack,
  onOpenShot,
  onExport,
}: Props) {
  const clips = useMemo<TimelineClip[]>(() => {
    let cursor = 0;
    const secondsPerFrame = project.fpsDen / project.fpsNum;
    return project.shots.map((shot, index) => {
      const duration = Math.max(1, shot.endFrame - shot.startFrame) * secondsPerFrame;
      const clip = {
        shot,
        index,
        start: cursor,
        end: cursor + duration,
        sourceStart: shot.startFrame * secondsPerFrame,
        sourceEnd: shot.endFrame * secondsPerFrame,
      };
      cursor += duration;
      return clip;
    });
  }, [project.fpsDen, project.fpsNum, project.shots]);
  const totalDuration = clips.at(-1)?.end || 0;
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [resolution, setResolution] = useState('1280x720');
  const [fps, setFps] = useState(() => {
    const value = Math.round(project.fpsNum / project.fpsDen);
    return [12, 24, 25, 30, 50, 60].includes(value) ? value : 24;
  });
  const [error, setError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const positionRef = useRef(0);
  const playStateRef = useRef({ playing: false, includeAudio: true });
  playStateRef.current = { playing, includeAudio };

  const currentClip = clips.find((clip) => playhead >= clip.start && playhead < clip.end)
    || (playhead >= totalDuration ? clips.at(-1) : clips[0]);

  const syncAudio = (position: number, autoplay: boolean) => {
    const video = videoRef.current;
    const clip = clips.find((item) => position >= item.start && position < item.end) || clips[0];
    if (!video || !clip || !mediaUrl) return;
    const offset = Math.max(0, Math.min(position - clip.start, clip.end - clip.start));
    const target = clip.sourceStart + offset;
    if (Number.isFinite(target) && Math.abs(video.currentTime - target) > 0.04) {
      try { video.currentTime = target; } catch { /* Metadata may not be ready yet. */ }
    }
    video.muted = !playStateRef.current.includeAudio;
    if (autoplay && playStateRef.current.playing && playStateRef.current.includeAudio) {
      video.play().catch(() => setAudioUnavailable(true));
    } else {
      video.pause();
    }
  };

  const seek = (position: number) => {
    const next = Math.max(0, Math.min(totalDuration, position));
    positionRef.current = next;
    setPlayhead(next);
    syncAudio(next, playing);
  };

  useEffect(() => {
    if (!playing || !totalDuration) return;
    let frame = 0;
    const startedAt = performance.now();
    const startPosition = positionRef.current >= totalDuration ? 0 : positionRef.current;
    positionRef.current = startPosition;
    setPlayhead(startPosition);
    let activeIndex = clips.findIndex((clip) => startPosition >= clip.start && startPosition < clip.end);
    syncAudio(startPosition, true);
    const tick = (now: number) => {
      const next = startPosition + (now - startedAt) / 1000;
      if (next >= totalDuration) {
        positionRef.current = totalDuration;
        setPlayhead(totalDuration);
        setPlaying(false);
        videoRef.current?.pause();
        return;
      }
      positionRef.current = next;
      setPlayhead(next);
      const nextIndex = clips.findIndex((clip) => next >= clip.start && next < clip.end);
      if (nextIndex !== activeIndex && nextIndex >= 0) {
        activeIndex = nextIndex;
        syncAudio(next, true);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    syncAudio(positionRef.current, playing);
  }, [includeAudio]);

  useEffect(() => {
    positionRef.current = 0;
    setPlayhead(0);
    setPlaying(false);
    setError('');
    videoRef.current?.pause();
  }, [project.name, clips.length]);

  useEffect(() => () => videoRef.current?.pause(), []);

  const exportVideo = useCallback(async () => {
    if (exporting) return;
    const [width, height] = resolution.split('x').map(Number);
    setError('');
    try {
      await onExport({ width, height, fps, includeAudio });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [exporting, resolution, fps, includeAudio, onExport]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        void exportVideo();
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        if (positionRef.current >= totalDuration) seek(0);
        setPlaying((value) => !value);
      }
      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        event.preventDefault();
        setPlaying(false);
        seek(positionRef.current + (event.code === 'ArrowLeft' ? -1 : 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [totalDuration, playing, exportVideo]);

  if (!clips.length) {
    return <main className="animatic-empty"><h1>动态预演还没有镜头</h1><p>先在拉片台完成切镜和代表帧，再来这里预演节奏。</p><button onClick={onBack}>返回拉片台</button></main>;
  }

  const timelineWidth = Math.max(900, totalDuration * 80 * zoom);
  return (
    <main className="animatic-view">
      <header className="animatic-header">
        <div className="animatic-heading">
          <button className="animatic-back" onClick={onBack} aria-label="返回拉片台">
            <ArrowLeft size={16} weight="regular" />
          </button>
          <div>
            <span className="eyebrow">ANIMATIC / 03</span>
            <h1>{project.name}</h1>
          </div>
        </div>
        <div className="animatic-export-settings">
          <label><span>尺寸</span><select value={resolution} onChange={(event) => setResolution(event.target.value)} disabled={exporting}>
            <option value="1280x720">1280 × 720</option>
            <option value="1920x1080">1920 × 1080</option>
            <option value="3840x2160">3840 × 2160</option>
          </select></label>
          <label><span>帧率</span><select value={fps} onChange={(event) => setFps(Number(event.target.value))} disabled={exporting}>
            {[12, 24, 25, 30, 50, 60].map((value) => <option key={value} value={value}>{value} fps</option>)}
          </select></label>
          <button className="primary-button compact" onClick={exportVideo} disabled={exporting}>
            <DownloadSimple size={14} weight="regular" />
            {exporting ? '正在渲染…' : '导出 MP4'}
          </button>
        </div>
      </header>

      <section className="animatic-stage">
        <p className="animatic-intro">
          动态预演（Animatic）：把每个镜头的代表帧按顺序连播，检查节奏与衔接；可同步原片音频，并导出 MP4。
        </p>
        <div className="animatic-screen">
          {currentClip && frameUrl(currentClip.shot)
            ? <img key={currentClip.shot.id} src={frameUrl(currentClip.shot)} alt={`镜头 ${currentClip.index + 1} 代表帧`} />
            : <div className="animatic-placeholder"><span>{String((currentClip?.index || 0) + 1).padStart(2, '0')}</span><p>未设置代表帧</p></div>}
          <div className="animatic-screen-meta">
            <span>SHOT {String((currentClip?.index || 0) + 1).padStart(2, '0')}</span>
            <span>{currentClip?.shot.shotSize || '未标景别'} · {currentClip?.shot.cameraMove || '未标运镜'}</span>
          </div>
        </div>
        <video
          ref={videoRef}
          src={mediaUrl}
          preload="auto"
          playsInline
          className="animatic-audio"
          onError={() => setAudioUnavailable(true)}
          onLoadedMetadata={() => syncAudio(positionRef.current, playing)}
        />
        <div className="animatic-transport">
          <button className="transport-skip" onClick={() => currentClip && seek(currentClip.start)} title="当前镜头起点" aria-label="当前镜头起点">
            <SkipBack size={15} weight="fill" />
          </button>
          <button className="transport-play" onClick={() => {
            if (positionRef.current >= totalDuration) seek(0);
            setPlaying((value) => !value);
          }} aria-label={playing ? '暂停' : '播放'}>
            {playing ? <Pause size={17} weight="fill" /> : <Play size={17} weight="fill" />}
          </button>
          <button className="transport-skip" onClick={() => {
            const next = clips[(currentClip?.index || 0) + 1];
            if (next) seek(next.start); else seek(totalDuration);
          }} title="下一镜头" aria-label="下一镜头">
            <SkipForward size={15} weight="fill" />
          </button>
          <span className="transport-time">{timecode(playhead)} <i>/</i> {timecode(totalDuration)}</span>
          <label className="audio-toggle"><input type="checkbox" checked={includeAudio} onChange={(event) => setIncludeAudio(event.target.checked)} /> 原片音频</label>
          <span className="transport-hint">空格 播放 / 暂停 · ← → 移动 1 秒</span>
        </div>
        {audioUnavailable && includeAudio && <p className="audio-warning">无法读取原片音频，画面预览仍可继续；导出时会自动检测音轨。</p>}
      </section>

      <section className="animatic-timeline-section">
        <div className="animatic-timeline-toolbar">
          <div><strong>镜头时间线</strong><span>{clips.length} 个镜头 · {timecode(totalDuration)}</span></div>
          <label>缩放 <input type="range" min="0.5" max="4" step="0.25" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label>
        </div>
        <div className="animatic-scroll">
          <div className="animatic-track" style={{ width: timelineWidth }} onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            seek((event.clientX - rect.left) / rect.width * totalDuration);
          }}>
            <div className="animatic-playhead" style={{ left: `${totalDuration ? playhead / totalDuration * 100 : 0}%` }}><i /></div>
            {clips.map((clip) => <button
              key={clip.shot.id}
              className={`animatic-clip ${currentClip?.shot.id === clip.shot.id ? 'active' : ''}`}
              style={{ width: `${(clip.end - clip.start) / totalDuration * 100}%` }}
              onClick={(event) => { event.stopPropagation(); seek(clip.start); }}
              onDoubleClick={() => onOpenShot(clip.shot.id)}
              title="单击定位，双击回拉片台编辑"
            >
              <span className="animatic-clip-image">{frameUrl(clip.shot) ? <img src={frameUrl(clip.shot)} alt="" /> : <i>无代表帧</i>}</span>
              <span className="animatic-clip-info"><strong>{String(clip.index + 1).padStart(2, '0')}</strong><small>{timecode(clip.end - clip.start)}</small></span>
            </button>)}
          </div>
        </div>
      </section>

      {exporting && <div className="animatic-progress" role="status"><div><span>正在生成 Animatic MP4</span><strong>{Math.round((exportProgress || 0) * 100)}%</strong></div><progress max="1" value={exportProgress || 0} /><p>逐镜合成代表帧与原片音频，长片渲染期间可以继续查看时间线。</p></div>}
      {error && <div className="animatic-error" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}
    </main>
  );
}
