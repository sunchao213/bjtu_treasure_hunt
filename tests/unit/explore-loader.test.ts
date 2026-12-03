import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createExploreLoader, type ExploreLoader } from '../../src/modules/ui/explore-loader';

class Element extends EventTarget {
  className = '';
  hidden = false;
  textContent = '';
  children: Element[] = [];
  attributes = new Map<string, string>();
  error: { code: number } | null = null;
  currentTime = 0;
  playbackRate = 1;
  play = vi.fn<() => Promise<void> | undefined>(() => Promise.resolve());
  pause = vi.fn();
  classList = {
    contains: (name: string) => this.className.split(' ').includes(name),
    add: (...names: string[]) => {
      this.className = [...new Set([...this.className.split(' '), ...names])].join(' ');
    },
    remove: (...names: string[]) => {
      this.className = this.className
        .split(' ')
        .filter((name) => !names.includes(name))
        .join(' ');
    },
  };
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  append(...elements: Element[]) {
    this.children.push(...elements);
  }
  emit(name: string) {
    this.dispatchEvent(new Event(name));
  }
}
let root: Element;
let video: Element;
let loader: ExploreLoader;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('__GAME_ASSET_VERSION__', 'test');
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', {
    createElement: () => new Element(),
    body: {
      append: (element: Element) => {
        root = element;
      },
    },
  });
  loader = createExploreLoader();
  video = root.children[0]!;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('exploration transition', () => {
  it('shows a loading indicator immediately until playback starts', () => {
    void loader.play();
    expect(root.hidden).toBe(false);
    expect(root.classList.contains('is-buffering')).toBe(true);
    expect(video.playbackRate).toBe(1);
    video.emit('playing');
    expect(root.classList.contains('is-buffering')).toBe(false);
  });
  it('handles an error that occurred during hidden preload', async () => {
    video.error = { code: 4 };
    video.emit('error');
    const done = loader.play();
    loader.hide();
    expect(root.classList.contains('is-fallback')).toBe(true);
    expect(video.play).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1580);
    await done;
    expect(loader.isShowing()).toBe(false);
  });
  it('falls back when play never resolves and no media error arrives', async () => {
    video.play.mockReturnValue(new Promise(() => {}));
    const done = loader.play();
    loader.hide();
    await vi.advanceTimersByTimeAsync(1500);
    expect(root.classList.contains('is-fallback')).toBe(true);
    await vi.advanceTimersByTimeAsync(380);
    await done;
    expect(root.hidden).toBe(true);
  });
  it('shows a hint again if playback stalls midway', async () => {
    const done = loader.play();
    loader.hide();
    video.emit('playing');
    await vi.advanceTimersByTimeAsync(500);
    video.emit('waiting');
    expect(root.classList.contains('is-buffering')).toBe(true);
    await vi.advanceTimersByTimeAsync(1880);
    await done;
    expect(root.hidden).toBe(true);
  });
  it('cancels the buffer timeout when playback recovers', async () => {
    void loader.play();
    loader.hide();
    video.emit('waiting');
    await vi.advanceTimersByTimeAsync(500);
    video.emit('playing');
    await vi.advanceTimersByTimeAsync(1500);
    expect(root.classList.contains('is-fallback')).toBe(false);
    expect(root.hidden).toBe(false);
  });
  it('handles rejected and synchronously blocked playback', async () => {
    video.play.mockRejectedValueOnce(new Error('NotSupportedError'));
    const first = loader.play();
    loader.hide();
    await vi.advanceTimersByTimeAsync(1580);
    await first;
    expect(root.classList.contains('is-fallback')).toBe(true);
    video.play.mockImplementationOnce(() => {
      throw new Error('NotAllowedError');
    });
    const second = loader.play();
    loader.hide();
    await vi.advanceTimersByTimeAsync(1580);
    await second;
    expect(root.hidden).toBe(true);
  });
  it('settles playback only after the fade has finished', async () => {
    const settled = vi.fn();
    const done = loader.play().then(settled);
    loader.hide();
    video.emit('playing');
    video.emit('ended');
    await vi.advanceTimersByTimeAsync(1200);
    expect(root.classList.contains('is-leaving')).toBe(true);
    expect(settled).not.toHaveBeenCalled();
    expect(loader.isShowing()).toBe(true);
    await vi.advanceTimersByTimeAsync(380);
    await done;
    expect(settled).toHaveBeenCalledOnce();
    expect(root.hidden).toBe(true);
  });
  it('waits for the caller when the scene is still loading', async () => {
    const done = loader.play();
    video.error = { code: 3 };
    video.emit('error');
    await vi.advanceTimersByTimeAsync(2000);
    expect(root.hidden).toBe(false);
    expect(root.classList.contains('is-leaving')).toBe(false);
    loader.hide();
    await vi.advanceTimersByTimeAsync(380);
    await done;
    expect(root.hidden).toBe(true);
  });
  it('retains the seven second maximum if an ended event never arrives', async () => {
    const done = loader.play();
    video.emit('playing');
    await vi.advanceTimersByTimeAsync(7000);
    expect(root.classList.contains('is-leaving')).toBe(true);
    await vi.advanceTimersByTimeAsync(380);
    await done;
  });
  it('cancels immediately without waiting for the minimum', async () => {
    const done = loader.play();
    loader.cancel();
    expect(root.classList.contains('is-leaving')).toBe(true);
    await vi.advanceTimersByTimeAsync(380);
    await done;
    expect(root.hidden).toBe(true);
  });
  it('ignores stale play rejections and fade timers after restarting', async () => {
    let rejectOld!: (reason: Error) => void;
    video.play.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectOld = reject;
      }),
    );
    const old = loader.play();
    loader.cancel();
    const current = loader.play();
    await old;
    video.emit('playing');
    rejectOld(new Error('old playback aborted'));
    await vi.advanceTimersByTimeAsync(400);
    expect(root.classList.contains('is-fallback')).toBe(false);
    expect(root.hidden).toBe(false);
    loader.cancel();
    await vi.advanceTimersByTimeAsync(380);
    await current;
  });
  it('ships H.264 video with metadata ahead of media for fast startup', () => {
    const bytes = readFileSync(
      new URL('../../public/assets/ui/explore-loading.mp4', import.meta.url),
    );
    expect(bytes.includes(Buffer.from('avc1'))).toBe(true);
    expect(bytes.includes(Buffer.from('hvc1'))).toBe(false);
    expect(bytes.indexOf(Buffer.from('moov'))).toBeLessThan(bytes.indexOf(Buffer.from('mdat')));
  });
});
