// A sustained stall is a better hint for the next few clips than an optimistic
// connection estimate. Avoid changing the source of an already preloaded player.
let constrainedUntil = 0;

export function noteStall() {
  constrainedUntil = Date.now() + 60_000;
}

export function planPlayback(url, low, original, connection = navigator.connection) {
  const { saveData, effectiveType, downlink, rtt, type } = connection || {};
  const limited = saveData || /2g|3g/.test(effectiveType) || (downlink > 0 && downlink < 2.5)
    || rtt >= 400 || Date.now() < constrainedUntil;
  const fast = !limited && type !== 'cellular' && (downlink >= 8 || type === 'wifi' || type === 'ethernet');
  // The first item is both the preload and playback rendition. Never upgrade
  // mid-playback. On a hard failure let a broken low rendition retry standard.
  const choices = limited ? [low, url] : fast ? [original, url, low] : [url, low];
  return { urls: [...new Set(choices.filter(Boolean))], preload: !limited, limited };
}

// One visit to a card. Accumulate wall time only while the media clock is
// advancing. Merge position intervals to avoid counting a scrub as completion
// or a replay as additional coverage.
export function watchSession() {
  let started = null;
  let position = 0;
  let previous = 0;
  let seconds = 0;
  let duration = 0;
  let rewatches = 0;
  const ranges = [];

  function play(video) {
    if (!video || started !== null) return;
    started = performance.now();
    previous = position = video.currentTime;
    if (Number.isFinite(video.duration)) duration = video.duration;
  }

  function sample(video) {
    if (started === null || !video || video.seeking) return;
    previous = video.currentTime;
    if (Number.isFinite(video.duration)) duration = video.duration;
  }

  function stop(video) {
    if (started === null) return;
    sample(video);
    if (previous > position) {
      const end = previous;
      seconds += Math.min((performance.now() - started) / 1000, (end - position) / (video?.playbackRate || 1));
      ranges.push([position, end]);
    }
    started = null;
  }

  function seeking(video) {
    // Native looping seeks from the end to zero. Do not count a scrub to
    // zero or the seek used to restore position after switching renditions.
    if (started !== null && duration && video?.currentTime < .25 && previous > duration - .5) {
      ranges.push([position, duration]);
      seconds += Math.min((performance.now() - started) / 1000, duration - position);
      rewatches++;
      started = null;
    } else {
      stop();
    }
  }

  function finish(video) {
    stop(video);
    let covered = 0, last = 0;
    for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
      covered += Math.max(0, end - Math.max(last, start));
      last = Math.max(last, end);
    }
    const completion = duration ? Math.min(1, covered / duration) : 0;
    return { seconds: +seconds.toFixed(2), completion: +completion.toFixed(3), rewatches };
  }

  return { play, stop, sample, seeking, finish };
}
