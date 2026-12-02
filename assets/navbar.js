// Select DOM elements
const menuLink = document.querySelector(".menu_link");
const navbarBack = document.querySelector(".navbar_back");
const navMenuLinks = document.querySelectorAll(".navmenu_link");
const hummingBirdNav = document.querySelector(".humming_bird-nav");
const navToggle = document.querySelector(".centered-nav__toggle");

let menuOpen = false;

// Build GSAP timeline
const menuTimeline = gsap.timeline({
  paused: true,
  defaults: {
    ease: "cubic-bezier(0.16, 1, 0.3, 1)",
  },
});

// Timeline animation
menuTimeline
  .to(navbarBack, {
    height: "100%",
    duration: 0.6,
  })
  .fromTo(
    hummingBirdNav,
    { opacity: 0, yPercent: -10, xPercent: 10 },
    { opacity: 1, yPercent: 0, xPercent: 0, duration: 0.5 },
    "-=0.3"
  )
  .fromTo(
    navMenuLinks,
    {
      opacity: 0,
      yPercent: 20,
      filter: "blur(10px)",
    },
    {
      opacity: 1,
      yPercent: 0,
      filter: "blur(0px)",
      duration: 0.3,
      stagger: 0.05,
    },
    "-=0.5"
  );

// Open menu
const openMenu = () => {
  menuOpen = true;
  document.body.style.overflow = "hidden";
  document.documentElement.setAttribute("data-navigation-status", "active");
  menuTimeline.play();
};

// Close menu
const closeMenu = () => {
  menuOpen = false;
  document.body.style.overflow = "";
  document.documentElement.setAttribute("data-navigation-status", "not-active");
  menuTimeline.reverse();
};

// Toggle menu on click
menuLink.addEventListener("click", () => {
  menuOpen ? closeMenu() : openMenu();
});

// Close on ESC key
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menuOpen) {
    closeMenu();
  }
});
