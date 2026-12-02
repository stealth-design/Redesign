document.addEventListener("DOMContentLoaded", () => {
  // Define the custom ease

  // hero fold interaction starts here

  const heroImage = document.querySelector(".home_hero_img");
  const branch = document.querySelector(".home_hero_branch");
  const mountain = document.querySelector(".home_hero_mountain");
  const bird1 = document.querySelector(".home_hero_bird_1");
  const bird2 = document.querySelector(".home_hero_bird_2");

  document.addEventListener("mousemove", (e) => {
    const xNorm = e.clientX / window.innerWidth - 0.5;
    const yNorm = e.clientY / window.innerHeight - 0.5;

    gsap.to(heroImage, {
      x: xNorm * 30,
      y: yNorm * 30,
      duration: 0.5,
      ease: "power2.out",
    });

    gsap.to(branch, {
      x: -xNorm * 20,
      y: -yNorm * 20,
      duration: 0.5,
      ease: "power2.out",
    });

    gsap.to(mountain, {
      x: xNorm * 10,
      y: yNorm * 8,
      duration: 0.5,
      ease: "power2.out",
    });
  });

  gsap.to(bird1, {
    x: "+=20",
    y: "+=10",
    duration: 2,
    yoyo: true,
    repeat: -1,
    ease: "sine.inOut",
  });

  gsap.to(bird2, {
    x: "-=20",
    y: "+=10",
    duration: 2.5,
    yoyo: true,
    repeat: -1,
    ease: "sine.inOut",
  });

  // hero fold interaction ends here

  // third fold interaction starts here

  gsap
    .timeline({
      scrollTrigger: {
        trigger: ".home_experiences_cards",
        start: "top 70%",
        ease: "power3.out",
      },
    })
    .fromTo(
      ".home_experiences_cards",
      { yPercent: 10, opacity: 0, filter: "blur(10px)" },
      {
        yPercent: 0,
        opacity: 1,
        filter: "blur(0px)",
        stagger: 0.1,
      }
    );

  // third fold interaction ends here

  // fourth fold interaction starts here

  gsap.to(".humming_bird_event", {
    x: "+=20",
    y: "+=10",
    duration: 2,
    yoyo: true,
    repeat: -1,
    ease: "sine.inOut",
  });

  gsap
    .timeline({
      scrollTrigger: {
        trigger: ".event_card_image",
        start: "top bottom",
        end: "bottom top",
        scrub: true,
      },
    })
    .fromTo(".event_card_image", { yPercent: -20 }, { yPercent: 20 }, 0);

  gsap.fromTo(
    ".event_card",
    { xPercent: 15, opacity: 0, filter: "blur(10px)" },
    {
      xPercent: 0,
      opacity: 1,
      filter: "blur(0px)",
      stagger: 0.2,
      scrollTrigger: {
        trigger: ".event_card_image",
        start: "top 50%",
      },
    }
  );

  // fourth fold interaction ends here

  // fifth fold interaction starts here
  gsap.fromTo(
    ".home_afterwork_cards",
    { yPercent: 10, opacity: 0, filter: "blur(10px)" },
    {
      yPercent: 0,
      opacity: 1,
      filter: "blur(0px)",
      stagger: 0.1,
      scrollTrigger: {
        trigger: ".home_afterwork_cards",
        start: "top 70%",
      },
    }
  );

  // fifth fold interaction ends here

  // sixth fold interaction starts here

  gsap.fromTo(
    ".home_lineup_card",
    { xPercent: 10, opacity: 0, filter: "blur(10px)" },
    {
      xPercent: 0,
      opacity: 1,
      filter: "blur(0px)",
      stagger: 0.1,
      scrollTrigger: {
        trigger: ".home_lineup_card",
        start: "top bottom",
        end: "top center",
        scrub: true,
      },
    }
  );

  // sixth fold interaction ends here

  // vinyl interaction

  gsap.fromTo(
    ".lineup_vinyl_image_wrapper",
    { rotate: 0 },
    {
      rotate: 360,
      duration: 10,
      ease: "none",
      repeat: -1,
      transformOrigin: "50% 50%",
    }
  );

  // Box shadow pulse using fromTo (looping)
  gsap.fromTo(
    ".lineup_vinyl_image_wrapper",
    {
      boxShadow: "0 0 100px 0 rgba(255, 144, 131, 0.5)",
    },
    {
      boxShadow: "0 0 150px 0 rgba(255, 144, 131, 0.9)",
      duration: 2,
      ease: "sine.inOut",
      yoyo: true,
      repeat: -1,
    }
  );

  gsap.fromTo(
    ".vinyl_line",
    {
      scale: 0.8,
      opacity: 1,
    },
    {
      scale: 1.2,
      opacity: 0,
      duration: 2,
      repeat: -1,
      yoyo: false, // For ripple expansion effect
      stagger: {
        repeat: -1,
      },
    }
  );

  gsap.fromTo(
    ".vinyl_line_small",
    {
      scale: 0.8,
      opacity: 1,
    },
    {
      scale: 1.2,
      opacity: 0,
      duration: 2,
      repeat: -1,
      yoyo: false, // For ripple expansion effect
      stagger: {
        repeat: -1,
      },
    }
  );
  // vinyl interaction ends here

  //eight fold interaction starts

  gsap.fromTo(
    ".home_halloffame_item",
    { yPercent: 10, opacity: 0, filter: "blur(10px)" },
    {
      yPercent: 0,
      opacity: 1,
      filter: "blur(0px)",
      stagger: 0.1,
      scrollTrigger: {
        trigger: ".home_halloffame_item",
        start: "top bottom-=10%",
      },
    }
  );

  // eight fold interaction ends here

  window.addEventListener("load", () => {
    ScrollTrigger.refresh();
  });

  const loadbird1 = document.querySelector(".loader_bird");
  const loadbird2 = document.querySelector(".loader_bird_2");
  gsap.to(loadbird1, {
    x: "+=20",
    y: "+=10",
    duration: 2,
    yoyo: true,
    repeat: -1,
    ease: "sine.inOut",
  });

  gsap.to(loadbird2, {
    x: "-=20",
    y: "+=10",
    duration: 2.5,
    yoyo: true,
    repeat: -1,
    ease: "sine.inOut",
  });
});
