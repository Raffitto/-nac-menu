console.log("NAC HTML SHELL LOADED", window.location.href);
(function (hostname) {
  const host = (hostname || "").toLowerCase();
  if (/-reviews\.netlify\.app$/i.test(host) || host === "nac-khobar-reviews.netlify.app") {
    window.__NAC_REVIEW_MODE__ = true;
    window.__NAC_PRINTED_QR_HOST__ = true;
    console.log("NAC PRINTED QR HOST", host);
  }
})(window.location.hostname);
