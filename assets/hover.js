document
  .querySelectorAll(".learn_more_button, .learn_more_button_white")
  .forEach((button) => {
    let rotateTween;

    button.addEventListener("mouseenter", () => {
      const starWrapperButton = button.querySelector(".star_wrapper_button");

      // Unified hover color
      button.style.backgroundColor = "#EF464E";
      button.style.color = "white";

      rotateTween = gsap.to(starWrapperButton, {
        scale: 1.1,
        rotation: 360,
        duration: 4,
        ease: "linear",
        repeat: -1,
      });
    });

    button.addEventListener("mouseleave", () => {
      const starWrapperButton = button.querySelector(".star_wrapper_button");

      gsap.to(starWrapperButton, {
        scale: 1,
        rotation: 0,
        duration: 0.5,
        ease: "power2.out",
        overwrite: "auto",
      });

      if (rotateTween) rotateTween.kill();

      // Restore original color based on class
      if (button.classList.contains("learn_more_button")) {
        button.style.backgroundColor = "black";
        button.style.color = "white";
      } else if (button.classList.contains("learn_more_button_white")) {
        button.style.backgroundColor = "white";
        button.style.color = "black";
      }
    });
  });

window.addEventListener("load", () => {
  ScrollTrigger.refresh();
});
