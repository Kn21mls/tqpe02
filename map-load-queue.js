// Keep the loading view responsive without paying an extra display refresh for
// each collision batch. A timer from rAF resumes in a task after the paint
// opportunity, rather than doing the build work inside the rAF callback.
function afterFrameOpportunity() {
  return new Promise(resolve => {
    if (document.hidden) setTimeout(resolve, 0);
    else requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

export async function buildMapBoundsTrees(meshes, build, {
  now = () => performance.now(), yieldFrame = afterFrameOpportunity, budget = 8,
} = {}) {
  let deadline = now() + budget;
  for (let i = 0; i < meshes.length; i++) {
    const {geometry} = meshes[i];
    if (!geometry.boundsTree) build.call(geometry);
    if (i + 1 < meshes.length && now() >= deadline) {
      await yieldFrame();
      deadline = now() + budget;
    }
  }
}
