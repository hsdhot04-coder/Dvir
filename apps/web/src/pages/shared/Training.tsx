import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Pause, Play } from 'lucide-react';
import type { Role } from '../../types';
import { TRAINING_VIDEOS } from '../../data/seed';
import { useDemo } from '../../store/DemoContext';
import { PageHeader } from '../../components/AppShell';
import { Button, Card, ProgressBar, SectionTitle } from '../../components/ui';
import { VideoCard } from '../../components/cards';

export function TrainingPage({ role }: { role: Role }) {
  const { state } = useDemo();
  const navigate = useNavigate();
  const completed = TRAINING_VIDEOS.filter((v) => state.training[v.id]?.completed).length;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Training Videos" subtitle="Watch & learn" />

      <Card className="mb-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-slate-900">My Progress</div>
            <div className="text-sm text-slate-500">
              Completed: {completed} / {TRAINING_VIDEOS.length}
            </div>
          </div>
          <div className="text-2xl font-extrabold text-[var(--brand)]">
            {Math.round((completed / TRAINING_VIDEOS.length) * 100)}%
          </div>
        </div>
        <ProgressBar value={(completed / TRAINING_VIDEOS.length) * 100} className="mt-2" />
        {completed === TRAINING_VIDEOS.length && (
          <p className="mt-2 text-sm font-semibold text-green-700">
            All training complete — nothing overdue.
          </p>
        )}
      </Card>

      <SectionTitle>All Courses</SectionTitle>
      <div className="space-y-3">
        {TRAINING_VIDEOS.map((v) => (
          <VideoCard
            key={v.id}
            video={v}
            progress={state.training[v.id]}
            onClick={() => navigate(`/${role}/training/${v.id}`)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Mock video player — a timer advances "playback"; completion is recorded
 * automatically at 100% (TrainingHub in production).
 */
export function TrainingDetail({ role }: { role: Role }) {
  const { id } = useParams();
  const { state, training } = useDemo();
  const navigate = useNavigate();
  const video = TRAINING_VIDEOS.find((v) => v.id === id);
  const saved = id ? state.training[id] : undefined;

  const [progress, setProgress] = useState(saved?.progress ?? 0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval>>();

  useEffect(() => {
    if (!playing) return;
    timer.current = setInterval(() => {
      setProgress((p) => {
        const next = Math.min(100, p + 2);
        if (next >= 100) setPlaying(false);
        return next;
      });
    }, 120); // ~6s demo playback
    return () => clearInterval(timer.current);
  }, [playing]);

  useEffect(() => {
    if (id && progress > (saved?.progress ?? 0)) training.setProgress(id, progress);
  }, [progress]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!video) return null;
  const done = progress >= 100 || (saved?.completed ?? false);

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title={video.title}
        subtitle={`${video.duration} · ${video.required ? 'Required' : 'Optional'}`}
        onBack={() => navigate(`/${role}/training`)}
      />

      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-2xl bg-slate-900">
        {done ? (
          <div className="flex flex-col items-center gap-2 text-white">
            <CheckCircle2 size={52} className="text-green-400" />
            <div className="text-lg font-extrabold tracking-wide">TRAINING COMPLETED ✓</div>
          </div>
        ) : (
          <button
            onClick={() => setPlaying((p) => !p)}
            className="flex h-20 w-20 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={36} /> : <Play size={36} className="ml-1" />}
          </button>
        )}
        <span className="absolute left-3 top-3 rounded bg-black/50 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white">
          SAMPLE DEMO VIDEO
        </span>
        <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/20">
          <div
            className="h-full bg-[var(--brand)] transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between text-xs font-semibold text-slate-500">
        <span>{Math.round(progress)}% watched</span>
        <span>{video.duration}</span>
      </div>

      <Card className="mt-4">
        <h3 className="font-bold text-slate-900">About this course</h3>
        <p className="mt-1 text-sm text-slate-600">{video.description}</p>
      </Card>

      {!done && (
        <Button
          variant="outline"
          className="mt-4 w-full"
          onClick={() => setProgress(100)}
        >
          Mark Complete
        </Button>
      )}
      {done && (
        <Button className="mt-4 w-full" onClick={() => navigate(`/${role}/training`)}>
          Back to Training
        </Button>
      )}
    </div>
  );
}
