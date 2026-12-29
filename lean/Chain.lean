import Std

/- The moving masses are indexed 1,…,n. Boundary positions 0 and n+1
   are fixed. Only the trigonometric identities used to form the sine
   table and the distinctness of its eigenvalues are inputs to the algebra. -/
namespace CMKit.Chain
open Lean.Grind
variable {K : Type} [Field K]
attribute [local instance] Semiring.natCast

def total (f : Nat → K) : Nat → K
  | 0 => 0
  | n+1 => total f n + f (n+1)

def inner (u v : Nat → K) (n : Nat) := total (fun i => u i * v i) n

-- L is the positive nearest-neighbour stiffness matrix with unit springs.
def L (u : Nat → K) (i : Nat) := 2*u i - u (i-1) - u (i+1)

-- For uᵢ = sin(i θ), addition gives the recurrence with c = cos θ.
-- The half-angle s = sin(θ/2) avoids subtracting near-equal cosines.
theorem eigenvalue (u : Nat → K) (i : Nat) (c s : K)
    (recurrence : u (i-1) + u (i+1) = 2*c*u i) (half : c = 1-2*s^2) :
    L u i = 4*s^2*u i := by
  unfold L
  grind

theorem frequency (m k s w : K) (scale : m*w^2 = k) :
    m*(2*s*w)^2 = k*(4*s^2) := by grind

theorem inner_scale (u v : Nat → K) (n : Nat) (a : K) :
    inner u (fun j => v j * a) n = inner u v n * a := by
  unfold inner
  induction n with
  | zero => simp only [total]; grind
  | succ n ih => simp only [total]; grind

theorem inner_congr (u v w : Nat → K) (n : Nat)
    (eq : ∀ i, 1 ≤ i → i ≤ n → v i = w i) : inner u v n = inner u w n := by
  unfold inner
  induction n with
  | zero => rfl
  | succ n ih =>
    rw [total, total, eq (n+1) (by omega) (by omega),
        ih (fun i hi hn => eq i hi (by omega))]

-- Moving the stiffness operator between the two arguments of an inner
-- product leaves only boundary terms, which vanish at fixed walls.
def flux (u v : Nat → K) (i : Nat) := u i * v (i+1) - u (i+1) * v i

theorem green (u v : Nat → K) (a : K) (n : Nat)
    (hu : ∀ i, 1 ≤ i → i ≤ n → L u i = a*u i) :
    a*inner u v n - inner u (L v) n = flux u v n - flux u v 0 := by
  induction n with
  | zero => simp only [inner, total]; grind
  | succ n ih =>
    have prev := ih (fun i hi hn => hu i hi (by omega))
    have left := hu (n+1) (by omega) (by omega)
    simp only [L, Nat.add_sub_cancel] at left
    unfold inner flux at prev ⊢
    rw [total, total]
    simp only [L, Nat.add_sub_cancel] at prev ⊢
    grind

theorem orthogonal (u v : Nat → K) (a b : K) (n : Nat)
    (hu : ∀ i, 1 ≤ i → i ≤ n → L u i = a*u i)
    (hv : ∀ i, 1 ≤ i → i ≤ n → L v i = b*v i)
    (walls : u 0 = 0 ∧ v 0 = 0 ∧ u (n+1) = 0 ∧ v (n+1) = 0) (distinct : a ≠ b) :
    inner u v n = 0 := by
  have h := green u v a n hu
  have eq := inner_congr u (L v) (fun i => v i*b) n (by
    intro i lo hi
    rw [hv i lo hi]
    grind)
  rw [eq, inner_scale] at h
  unfold flux at h
  grind

-- For unscaled uᵢ = sin(iθ), take bᵢ = sin((2i+1)θ), s = sin θ.
-- The difference law is twice sin θ times cos(2iθ).
theorem sine_norm [IsCharP K 0] (n : Nat) (u b : Nat → K) (s : K)
    (nz : s ≠ 0) (ends : b 0 = s ∧ b n = -s)
    (law : ∀ i, b (i+1) - b i = 2*s*(1 - 2*u (i+1)^2)) :
    2*inner u u n = (n : K) + 1 := by
  have partialSum (k : Nat) :
      b k - b 0 = 2*s*((k:K) - 2*inner u u k) := by
    induction k with
    | zero => unfold inner; rw [total, Semiring.natCast_zero]; grind
    | succ k ih =>
      have := law k
      unfold inner at ih ⊢
      rw [total, Semiring.natCast_succ]
      grind
  have h := partialSum n
  clear partialSum law
  rw [ends.1, ends.2] at h
  grind

theorem scaled_norm (u : Nat → K) (scale : K) (n : Nat) :
    inner (fun j => scale*u j) (fun j => scale*u j) n = scale^2 * inner u u n := by
  unfold inner
  induction n with
  | zero => simp only [total]; grind
  | succ n ih => simp only [total]; grind

theorem normalised [IsCharP K 0] (u : Nat → K) (scale : K) (n : Nat)
    (h : 2*inner u u n = (n:K)+1) (factor : scale^2*((n:K)+1) = 2) :
    inner (fun j => scale*u j) (fun j => scale*u j) n = 1 := by
  rw [scaled_norm]
  grind

-- Applying the symmetric normalised sine table twice reconstructs a signal.
def project (table : Nat → Nat → K) (n : Nat) (x : Nat → K) (j : Nat) :=
  inner (table j) x n

theorem inner_add (u v w : Nat → K) (n : Nat) :
    inner u (fun j => v j + w j) n = inner u v n + inner u w n := by
  unfold inner
  induction n with
  | zero => simp only [total]; grind
  | succ n ih => simp only [total]; grind

theorem inner_zero (u : Nat → K) (n : Nat) : inner u (fun _ => 0) n = 0 := by
  unfold inner
  induction n with
  | zero => rfl
  | succ n ih => rw [total]; grind

theorem project_succ (table : Nat → Nat → K) (m : Nat) (x : Nat → K)
    (symm : ∀ j k, table j k = table k j) :
    project table (m+1) x = fun j =>
      project table m x j + table (m+1) j * x (m+1) := by
  funext j
  unfold project inner
  rw [total, symm j (m+1)]

theorem reconstruct (table : Nat → Nat → K) (n i : Nat) (x : Nat → K)
    (hi : 1 ≤ i ∧ i ≤ n) (symm : ∀ j k, table j k = table k j)
    (orth : ∀ k, 1 ≤ k → k ≤ n → inner (table i) (table k) n = if i = k then 1 else 0) :
    project table n (project table n x) i = x i := by
  have partialSum (m : Nat) (hm : m ≤ n) :
      inner (table i) (project table m x) n = if i ≤ m then x i else 0 := by
    induction m with
    | zero =>
      rw [show project table 0 x = fun _ => 0 by rfl, ite_eq_right (by omega)]
      exact inner_zero _ _
    | succ m ih =>
      rw [project_succ table m x symm, inner_add, inner_scale, ih (by omega),
          orth _ (by omega) hm]
      split <;> split <;> split <;> first | omega | grind
  exact (partialSum n (by omega)).trans (ite_eq_left hi.2)

theorem fixed_wall_reconstruction (table : Nat → Nat → K) (eigen : Nat → K)
    (n i : Nat) (x : Nat → K) (hi : 1 ≤ i ∧ i ≤ n)
    (symm : ∀ j k, table j k = table k j)
    (walls : ∀ j, table j 0 = 0 ∧ table j (n+1) = 0)
    (modes : ∀ j k, 1 ≤ k → k ≤ n → L (table j) k = eigen j * table j k)
    (distinct : ∀ j, 1 ≤ j → j ≤ n → i ≠ j → eigen i ≠ eigen j)
    (normal : inner (table i) (table i) n = 1) :
    project table n (project table n x) i = x i := by
  apply reconstruct table n i x hi symm
  intro k hlo hhi
  split
  · subst k
    exact normal
  · rename_i ne
    exact orthogonal _ _ _ _ n (modes i) (modes k)
      ⟨(walls i).1, (walls k).1, (walls i).2, (walls k).2⟩ (distinct k hlo hhi ne)

-- Transpose one finite sum. Applying this to the projected signal gives
-- Parseval's identity whenever the transform reconstructs its input.
theorem transpose (table : Nat → Nat → K) (n m : Nat) (x y : Nat → K)
    (symm : ∀ j k, table j k = table k j) :
    inner x (project table m y) n = inner (project table n x) y m := by
  induction m with
  | zero => exact inner_zero x n
  | succ m ih =>
    rw [project_succ table m y symm, inner_add, inner_scale, ih]
    have swap : inner x (table (m+1)) n = project table n x (m+1) := by
      unfold project inner
      congr 1
      funext i
      grind
    rw [swap]
    rfl

theorem parseval (table : Nat → Nat → K) (n : Nat) (x y : Nat → K)
    (symm : ∀ j k, table j k = table k j)
    (inv : ∀ i, 1 ≤ i → i ≤ n → project table n (project table n y) i = y i) :
    inner (project table n x) (project table n y) n = inner x y n := by
  rw [← transpose table n n x (project table n y) symm]
  exact inner_congr x _ y n inv

-- Sum over n+1 springs, including the two at the walls.
def springSum (x : Nat → K) (n : Nat) :=
  total (fun i => (x i - x (i-1))^2) (n+1)

theorem spring_energy (x : Nat → K) (n : Nat) (ends : x 0 = 0 ∧ x (n+1) = 0) :
    inner x (L x) n = springSum x n := by
  have partialSum (k : Nat) : inner x (L x) k =
      springSum x k - x (k+1) * (x (k+1) - x k) := by
    unfold inner springSum
    induction k with
    | zero => simp only [total, Nat.add_sub_cancel, ends.1]; grind
    | succ k ih =>
      rw [total, total]
      simp only [L, Nat.add_sub_cancel] at ih ⊢
      grind
  have := partialSum n
  grind

-- Twice the energy in modal coordinates equals twice the physical energy.
-- In the potential term k * eigen j is m * (omega j)^2.
theorem energy_decomposition (table : Nat → Nat → K) (eigen x v : Nat → K)
    (n : Nat) (m k : K) (ends : x 0 = 0 ∧ x (n+1) = 0)
    (symm : ∀ j i, table j i = table i j)
    (walls : ∀ j, table j 0 = 0 ∧ table j (n+1) = 0)
    (modes : ∀ j i, 1 ≤ i → i ≤ n → L (table j) i = eigen j * table j i)
    (distinct : ∀ i j, 1 ≤ i → i ≤ n → 1 ≤ j → j ≤ n → i ≠ j → eigen i ≠ eigen j)
    (normal : ∀ i, 1 ≤ i → i ≤ n → inner (table i) (table i) n = 1) :
    let u := project table n v
    let q := project table n x
    m * inner u u n + k * inner q (fun j => eigen j * q j) n =
    m * inner v v n + k * springSum x n := by
  have inv (y : Nat → K) (i : Nat) (lo : 1 ≤ i) (hi : i ≤ n) :
      project table n (project table n y) i = y i :=
    fixed_wall_reconstruction table eigen n i y ⟨lo, hi⟩ symm walls modes
      (fun j => distinct i j lo hi) (normal i lo hi)
  have diag : ∀ j, 1 ≤ j → j ≤ n →
      eigen j * project table n x j = project table n (L x) j := by
    intro j _ _
    have h := green (table j) x (eigen j) n (modes j)
    have := walls j
    unfold flux at h
    unfold project
    grind
  dsimp only
  rw [inner_congr (project table n x) _ _ n diag, parseval table n v v symm (inv v),
      parseval table n x (L x) symm (inv (L x)), spring_energy x n ends]

-- One modal evolution conserves m/2 times the quadratic form below.
theorem mode_energy (q v w c s : K) (unit : c^2+s^2 = 1) (nz : w ≠ 0) :
    (v*c-q*w*s)^2 + (w*(q*c+v*(s/w)))^2 = v^2 + (w*q)^2 := by
  rw [show w*(q*c+v*(s/w)) = w*q*c + v*s by grind]
  grind

end CMKit.Chain
