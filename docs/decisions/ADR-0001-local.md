# 0001 Local workspace (accepted)
M1 needs reproducible science and a responsive desktop UI. Choose strict TypeScript, React and Vite for controls and packaging, Three WebGL2 for projection and a dependency-free Rust library plus Wasm worker for dynamics. Native tests share the same code. A JS-only loop avoids compilation but gives up native parity. WebGPU adds a second compatibility path without a measured need. A server conflicts with offline experiments.

The cost is a second toolchain, asynchronous error handling and explicit snapshot copying. Validate native invariants, the compiled ABI and browser interactions. Revisit transfer strategy if profiling shows copy costs and revisit graphics support on device evidence. Keep persistence and audio outside the integrator.
