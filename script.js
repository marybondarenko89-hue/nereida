"use strict";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const mobileHero = window.matchMedia("(max-width: 719px)");

/**
 * A single video element avoids downloading both versions at once.
 * Autoplay starts muted; sound and playback are always user-controllable.
 */
function initHeroVideo() {
  const video = document.getElementById("heroVideo");
  const sound = document.getElementById("soundToggle");
  const play = document.getElementById("playToggle");
  const watch = document.getElementById("watchVideo");
  const hero = document.getElementById("top");
  if (!video || !sound || !play || !hero) return;

  let currentSource = "";
  let wantsPlay = !reducedMotion.matches;
  let inView = true;
  let sourceVersion = 0;
  let soundWanted = false;
  let mobileObjectUrl = "";
  let mobileDownload = null;

  function updateControls() {
    const soundOn = !video.muted;
    const paused = video.paused;
    sound.setAttribute("aria-pressed", String(soundOn));
    sound.setAttribute(
      "aria-label",
      soundOn ? "Выключить звук" : "Включить звук",
    );
    sound.title = sound.getAttribute("aria-label");
    play.setAttribute("aria-pressed", String(paused));
    play.setAttribute(
      "aria-label",
      paused ? "Воспроизвести видео" : "Остановить видео",
    );
    play.title = play.getAttribute("aria-label");
  }

  async function syncPlayback() {
    if (!wantsPlay || !inView || document.hidden) {
      video.pause();
      updateControls();
      return;
    }
    const version = sourceVersion;
    try {
      await video.play();
    } catch (error) {
      // If the browser blocks unmuted autoplay, retry muted.
      if (
        version === sourceVersion &&
        error.name === "NotAllowedError" &&
        !video.muted
      ) {
        video.muted = true;
        soundWanted = false;
        try {
          await video.play();
        } catch {
          // The play button allows a subsequent explicit user gesture.
        }
      }
    }
    updateControls();
  }

  // The host stores the original mobile MP4 as two byte-identical parts.
  // Local builds can use the regular MP4 directly (including file://).
  async function getMobileSource() {
    if (location.protocol === "file:" || !video.dataset.mobileParts) {
      return video.dataset.mobileSrc;
    }
    if (mobileObjectUrl) return mobileObjectUrl;
    if (!mobileDownload) {
      const paths = video.dataset.mobileParts.split(" ");
      mobileDownload = Promise.all(
        paths.map(async (path) => {
          const response = await fetch(path);
          if (!response.ok) throw new Error("Mobile video part unavailable");
          return response.arrayBuffer();
        }),
      )
        .then((parts) => {
          mobileObjectUrl = URL.createObjectURL(
            new Blob(parts, { type: "video/mp4" }),
          );
          return mobileObjectUrl;
        })
        .catch(() => {
          mobileDownload = null;
          return video.dataset.mobileSrc;
        });
    }
    return mobileDownload;
  }

  async function selectSource() {
    const mobile = mobileHero.matches;
    const source = mobile ? video.dataset.mobileSrc : video.dataset.desktopSrc;
    if (source === currentSource) return;
    currentSource = source;
    const version = ++sourceVersion;
    video.classList.remove("is-ready");
    video.pause();
    const resolved = mobile ? await getMobileSource() : source;
    if (version !== sourceVersion) return;
    video.muted = !soundWanted;
    video.src = resolved;
    video.load();
    syncPlayback();
  }

  video.addEventListener("loadeddata", () => video.classList.add("is-ready"));
  video.addEventListener("playing", () => {
    video.classList.add("is-ready");
    updateControls();
  });
  video.addEventListener("pause", updateControls);
  video.addEventListener("volumechange", updateControls);
  video.addEventListener("error", () => {
    video.classList.remove("is-ready");
    updateControls();
  });

  sound.addEventListener("click", () => {
    soundWanted = video.muted;
    video.muted = !soundWanted;
    if (soundWanted) {
      wantsPlay = true;
      syncPlayback();
    }
    updateControls();
  });

  play.addEventListener("click", () => {
    wantsPlay = video.paused;
    syncPlayback();
  });

  watch?.addEventListener("click", () => {
    wantsPlay = true;
    inView = true;
    if (video.readyState > 0) video.currentTime = 0;
    hero.scrollIntoView({
      behavior: reducedMotion.matches ? "auto" : "smooth",
    });
    syncPlayback();
  });

  mobileHero.addEventListener("change", selectSource);
  reducedMotion.addEventListener("change", () => {
    wantsPlay = !reducedMotion.matches;
    syncPlayback();
  });
  document.addEventListener("visibilitychange", syncPlayback);
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted && mobileObjectUrl)
      URL.revokeObjectURL(mobileObjectUrl);
  });

  if ("IntersectionObserver" in window) {
    const heroObserver = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        syncPlayback();
      },
      { threshold: 0.02 },
    );
    heroObserver.observe(hero);
  }

  selectSource();
  updateControls();
}

/** The mobile menu remains a normal landmark and supports keyboard navigation. */
function initMenu() {
  const toggle = document.getElementById("menuToggle");
  const links = document.getElementById("navLinks");
  if (!toggle || !links) return;

  function setOpen(open, returnFocus = false) {
    links.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
    if (returnFocus) toggle.focus();
  }

  toggle.addEventListener("click", () =>
    setOpen(toggle.getAttribute("aria-expanded") !== "true"),
  );
  links.addEventListener("click", (event) => {
    if (event.target.closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      toggle.getAttribute("aria-expanded") === "true"
    ) {
      setOpen(false, true);
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".floating-nav")) setOpen(false);
  });
  mobileHero.addEventListener("change", () => setOpen(false));
}

/**
 * Scroll-driven motion is reversible: the offset depends on each block's
 * position within the viewport, not a one-off intersection event.
 */
function initScrollMotion() {
  const items = [...document.querySelectorAll(".reveal")];
  const visible = new Set();
  let scheduled = false;

  function update() {
    scheduled = false;
    const height = window.innerHeight;
    if (reducedMotion.matches) return;
    for (const element of visible) {
      // Layout coordinates are unaffected by the reveal transform itself.
      let layoutTop = 0;
      for (let node = element; node; node = node.offsetParent) {
        layoutTop += node.offsetTop;
      }
      const top = layoutTop - window.scrollY;
      const bottom = top + element.offsetHeight;
      const enter = Math.max(
        0,
        Math.min(1, (height - top) / Math.min(220, height * 0.32)),
      );
      const leave = Math.max(
        0,
        Math.min(1, bottom / Math.min(170, height * 0.25)),
      );
      const offset = (1 - enter) * 32 - (1 - leave) * 20;
      const opacity = 0.68 + 0.32 * Math.min(enter, leave);
      element.style.setProperty("--reveal-y", offset.toFixed(2) + "px");
      element.style.setProperty("--reveal-opacity", opacity.toFixed(3));
    }
  }

  function schedule() {
    if (!scheduled && !reducedMotion.matches) {
      scheduled = true;
      requestAnimationFrame(update);
    }
  }

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        schedule();
      },
      { rootMargin: "200px 0px", threshold: 0 },
    );
    items.forEach((element) => observer.observe(element));
  } else {
    items.forEach((element) => visible.add(element));
  }

  function updatePreference() {
    document.documentElement.classList.toggle(
      "motion-enabled",
      !reducedMotion.matches,
    );
    if (reducedMotion.matches) {
      for (const element of items) {
        element.style.removeProperty("--reveal-y");
        element.style.removeProperty("--reveal-opacity");
      }
    } else {
      schedule();
    }
  }

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  reducedMotion.addEventListener("change", updatePreference);
  updatePreference();
}

/** A small, damped water ripple across the wordmark under a fine pointer. */
function initWordmark() {
  const wordmark = document.querySelector(".wordmark");
  const letters = [...document.querySelectorAll(".letter > span")];
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  if (!wordmark || !letters.length) return;

  let pointer = 3;
  let targetStrength = 0;
  let strength = 0;
  let frame = 0;

  function animate(time) {
    strength += (targetStrength - strength) * 0.075;
    if (strength < 0.005 && !targetStrength) {
      letters.forEach((letter) => letter.style.removeProperty("transform"));
      frame = 0;
      return;
    }
    letters.forEach((letter, index) => {
      const distance = Math.abs(index - pointer);
      const falloff = Math.exp(-distance * 0.24);
      const phase = time / 440 - distance * 0.95;
      const amplitude = strength * falloff;
      const x = Math.cos(phase) * amplitude * 2;
      const y = Math.sin(phase) * amplitude * 5;
      const angle = Math.cos(phase) * amplitude * 0.8;
      letter.style.transform =
        "translate3d(" +
        x.toFixed(2) +
        "px," +
        y.toFixed(2) +
        "px,0) rotate(" +
        angle.toFixed(2) +
        "deg)";
    });
    frame = requestAnimationFrame(animate);
  }

  function start(event) {
    if (reducedMotion.matches || !finePointer.matches) return;
    const bounds = wordmark.getBoundingClientRect();
    pointer = Math.max(
      0,
      Math.min(6, ((event.clientX - bounds.left) / bounds.width) * 7 - 0.5),
    );
    targetStrength = 1;
    if (!frame) frame = requestAnimationFrame(animate);
  }

  function stop() {
    targetStrength = 0;
  }

  wordmark.addEventListener("pointerenter", start);
  wordmark.addEventListener("pointermove", start);
  wordmark.addEventListener("pointerleave", stop);
  reducedMotion.addEventListener("change", stop);
}

initHeroVideo();
initMenu();
initScrollMotion();
initWordmark();
