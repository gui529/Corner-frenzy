const app = document.querySelector<HTMLDivElement>("#app")!;

app.innerHTML = `
  <main class="screen">
    <p class="lede">Pick a game. Each one is played online with a room code, or alone in practice.</p>
    <h1 class="hero-title">Online Games</h1>
    <div class="game-grid">
      <button class="game-card footmen" id="footmen" type="button">
        <small>4 corners · up to 8 players</small>
        <strong>Footmen Frenzy</strong>
        <span>Armies wait at the base until you call them. Hold Attack, drag onto an enemy, then release.</span>
      </button>
      <button class="game-card cannons" id="cannons" type="button">
        <small>4 sides · up to 8 players</small>
        <strong>Cannon Shootout</strong>
        <span>Play 1 vs 1 vs 1 vs 1, or 2 vs 2 vs 2 vs 2. Aim, set the power, and sink the other sides.</span>
      </button>
    </div>
  </main>`;

document.querySelector("#footmen")!.addEventListener("click", () => {
  location.href = "./footmen.html";
});
document.querySelector("#cannons")!.addEventListener("click", () => {
  location.href = "./cannon.html";
});
