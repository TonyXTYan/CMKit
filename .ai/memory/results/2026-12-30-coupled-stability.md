---
date: 2026-12-30
status: settled
---

# Coupled oscillator stability

Tony approved the [two-oscillator stability calculation](../../../docs/coupled-stability.md)
as a backend addition. Independent cross couplings allow the stiffness
eigenvalues to become complex while both displacements still decay. The API
returns both strict limits and the frequency squared at the oscillatory limit.
