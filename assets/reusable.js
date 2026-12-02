gsap.registerPlugin(ScrollTrigger, SplitText);

const createSplitScrollAnimation = (
  className,
  fromProps = {
    x: -10,
    autoAlpha: 0,
    stagger: 0.03,
    ease: "power4.inOut",
  },
  startPosition = "top bottom",
  endPosition = "top center"
) => {
  // Only run on desktop (e.g., min-width: 1024px)
  if (window.matchMedia("(min-width: 1024px)").matches) {
    document.querySelectorAll(`.${className}`).forEach((element) => {
      const split = SplitText.create(element, { type: "chars" });

      gsap
        .timeline({
          scrollTrigger: {
            trigger: element,
            start: startPosition,
            end: endPosition,
          },
        })
        .from(split.chars, fromProps);
    });
  }
};

// Use this class on any heading or text that should be split and animated
createSplitScrollAnimation("scroll_split_text");

gsap.fromTo(
  ".line",
  { width: "0%" },
  {
    width: "100%",
    duration: 1,
    scrollTrigger: {
      trigger: ".line",
      start: "top bottom-=10%",
    },
  }
);

gsap.fromTo(
  ".humming_bird_1",
  {
    y: "20%",
  },
  {
    y: "-20%",
    scrollTrigger: {
      trigger: ".humming_bird_1",
      start: "top bottom",
      end: "bottom top",
      scrub: true,
    },
  }
);

gsap.fromTo(
  ".swing_jazz_overflow",
  { yPercent: 20 },
  {
    yPercent: -20,
    stagger: 0.1,
    scrollTrigger: {
      trigger: ".swing_jazz_overflow",
      start: "top bottom",
      end: "bottom top",
      scrub: true,
    },
  }
);
gsap.registerPlugin(CustomEase);
CustomEase.create("slideshow-wipe", "0.6, 0.08, 0.02, 0.99");

function initSlideShow(el) {
  const ui = {
    el,
    slides: Array.from(el.querySelectorAll('[data-slideshow="slide"]')),
    inner: Array.from(el.querySelectorAll('[data-slideshow="parallax"]')),
    thumbs: Array.from(el.querySelectorAll('[data-slideshow="thumb"]')),
  };

  let current = 0;
  const length = ui.slides.length;
  let animating = false;
  let animationDuration = 0.9;

  let autoLoopTimer;
  const autoLoopInterval = 4; // seconds between slides

  // Set index for slides and thumbs
  ui.slides.forEach((slide, index) => {
    slide.setAttribute("data-index", index);
  });
  ui.thumbs.forEach((thumb, index) => {
    thumb.setAttribute("data-index", index);
  });

  ui.slides[current].classList.add("is--current");
  ui.thumbs[current].classList.add("is--current");

  function clearAutoLoop() {
    if (autoLoopTimer) autoLoopTimer.kill();
  }

  function startAutoLoop() {
    clearAutoLoop();
    autoLoopTimer = gsap.delayedCall(autoLoopInterval, () => {
      navigate(1);
      startAutoLoop();
    });
  }

  function navigate(direction, targetIndex = null) {
    if (animating) return;
    animating = true;
    clearAutoLoop();

    const previous = current;
    current =
      targetIndex !== null && targetIndex !== undefined
        ? targetIndex
        : direction === 1
        ? current < length - 1
          ? current + 1
          : 0
        : current > 0
        ? current - 1
        : length - 1;

    const currentSlide = ui.slides[previous];
    const currentInner = ui.inner[previous];
    const upcomingSlide = ui.slides[current];
    const upcomingInner = ui.inner[current];

    gsap
      .timeline({
        defaults: {
          duration: animationDuration,
          ease: "slideshow-wipe",
        },
        onStart: function () {
          upcomingSlide.classList.add("is--current");
          ui.thumbs[previous].classList.remove("is--current");
          ui.thumbs[current].classList.add("is--current");
        },
        onComplete: function () {
          currentSlide.classList.remove("is--current");
          animating = false;
          startAutoLoop();
        },
      })
      .to(currentSlide, { xPercent: -direction * 100 }, 0)
      .to(currentInner, { xPercent: direction * 50 }, 0)
      .fromTo(upcomingSlide, { xPercent: direction * 100 }, { xPercent: 0 }, 0)
      .fromTo(upcomingInner, { xPercent: -direction * 50 }, { xPercent: 0 }, 0);
  }

  function onClick(event) {
    clearAutoLoop();
    const targetIndex = parseInt(
      event.currentTarget.getAttribute("data-index"),
      10
    );
    if (targetIndex === current || animating) return;
    const direction = targetIndex > current ? 1 : -1;
    navigate(direction, targetIndex);
  }

  ui.thumbs.forEach((thumb) => {
    thumb.addEventListener("click", onClick);
  });

  // Start auto-loop on init
  startAutoLoop();

  return {
    destroy: function () {
      clearAutoLoop();
      ui.thumbs.forEach((thumb) => {
        thumb.removeEventListener("click", onClick);
      });
    },
  };
}

function initParallaxImageGalleryThumbnails() {
  const wrappers = document.querySelectorAll('[data-slideshow="wrap"]');
  wrappers.forEach((wrap) => initSlideShow(wrap));
}

document.addEventListener("DOMContentLoaded", () => {
  initParallaxImageGalleryThumbnails();
});
