// Resize logical size and pixel ratio together. The two-step Three.js
// setPixelRatio()/setSize() path resets the canvas twice, even at the same size.
export function syncRenderViewport(renderer, camera, size, width, height, scale, fov) {
  if (width <= 0 || height <= 0) return false;
  renderer.getSize(size);
  const resized = size.x !== width || size.y !== height || renderer.getPixelRatio() !== scale;
  if (resized) renderer.setDrawingBufferSize(width, height, scale);
  const aspect = width / height;
  if (camera.aspect !== aspect || camera.fov !== fov) {
    camera.aspect = aspect;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  return resized;
}
