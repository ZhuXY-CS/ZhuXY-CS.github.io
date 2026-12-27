/* ==========================================================================
   jQuery plugin settings and other scripts
   ========================================================================== */

$(document).ready(function(){
  // These should be the same as the settings in _variables.scss
  var scssLarge = 925; // pixels

  // Only layouts with a sticky footer need to reserve space for it.
  var footer = document.querySelector('.page__footer');
  if (footer && !document.body.classList.contains('homepage')) {
    var reserveFooter = function() {
      document.body.style.marginBottom = $(footer).outerHeight(true) + 'px';
    };
    reserveFooter();
    if ('ResizeObserver' in window) {
      new ResizeObserver(reserveFooter).observe(footer);
    } else {
      window.addEventListener('resize', reserveFooter);
    }
  }

  // FitVids init
  if (typeof $.fn.fitVids !== 'undefined') {
    $("#main").fitVids();
  }

  // Follow menu drop down
  $(".author__urls-wrapper button").on("click", function() {
    $(".author__urls").fadeToggle("fast", function() {});
    $(".author__urls-wrapper button").toggleClass("open");
  });

  // Restore the follow menu if toggled on a window resize
  if (!document.body.classList.contains('homepage')) {
    jQuery(window).on('resize', function() {
      if ($(window).width() >= scssLarge) $(".author__urls").css('display', '');
    });
  }

  // add lightbox class to all image links
  $("a[href$='.jpg'],a[href$='.jpeg'],a[href$='.JPG'],a[href$='.png'],a[href$='.gif']").addClass("image-popup");

  // Magnific-Popup options
  $(".image-popup").magnificPopup({
    type: 'image',
    tLoading: 'Loading image #%curr%...',
    gallery: {
      enabled: true,
      navigateByImgClick: true,
      preload: [0,1] // Will preload 0 - before current, and 1 after the current image
    },
    image: {
      tError: '<a href="%url%">Image #%curr%</a> could not be loaded.',
    },
    removalDelay: 500, // Delay in milliseconds before popup is removed
    // Class that is added to body when popup is open.
    // make it unique to apply your CSS animations just to this exact popup
    mainClass: 'mfp-zoom-in',
    callbacks: {
      beforeOpen: function() {
        // just a hack that adds mfp-anim class to markup
        this.st.image.markup = this.st.image.markup.replace('mfp-figure', 'mfp-figure mfp-with-anim');
      }
    },
    closeOnContentClick: true,
    midClick: true // allow opening popup on middle mouse click. Always set it to true if you don't provide alternative source.
  });

});