/*
 * FightPass - Rodape padrao (direitos reservados).
 * Aparece no fim de todas as telas: dentro da area principal quando ela existe, ou no fim da pagina.
 */
(function () {
  "use strict";

  function addFooter() {
    if (document.querySelector(".site-footer")) return;
    var footer = document.createElement("footer");
    footer.className = "site-footer no-print";
    footer.innerHTML =
      "<p>&copy; " + new Date().getFullYear() + " FightPass. Todos os direitos reservados.</p>" +
      "<p>Projeto acadêmico de conclusão de curso – Centro Universitário Senac Santo Amaro.</p>";
    document.body.appendChild(footer);
    // Nas telas com menu lateral, o rodape acompanha a area principal.
    var main = document.querySelector("main.main-content");
    if (main && document.body.classList.contains("app-shell")) {
      var left = window.getComputedStyle(main).marginLeft;
      if (left && left !== "0px") footer.style.marginLeft = left;
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addFooter);
  else addFooter();
})();
