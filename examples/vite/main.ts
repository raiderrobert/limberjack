document.querySelector("button")!.onclick = async function () {
  const [{ mount }, { default: design }] = await Promise.all([
    import("limberjack"),
    import("limberjack/example.json"),
  ]);
  const stage = mount(document.querySelector("canvas")!);
  stage.draw(
    design as unknown as import("limberjack").Design,
    design.poses.rest as import("limberjack").Pose,
    "bright",
  );
  document.querySelector("button")!.disabled = true;
};
