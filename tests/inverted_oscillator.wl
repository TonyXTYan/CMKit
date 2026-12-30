Get["wolfram/InvertedOscillator.wl"];
assert[expr_] := If[!TrueQ[expr], Print["Check failed: ", expr]; Exit[1]];
Do[
  m = InvertedOscillator[s/2,0,2,4,Log[2]/2];
  assert[m["status"] == "recoverable"];
  assert[Abs[N[m["captureTime"]-Log[2]/2]] < 10^-12];
  assert[Abs[N[m["x"]-3 s/8]] < 10^-12];
  assert[Abs[N[m["v"]+3 s/4]] < 10^-12];
  assert[m["force"] == 0],
  {s, {-1,1}}];
edge = InvertedOscillator[1/2,1/2,1,1,1];
assert[edge["status"] == "boundary" && edge["growing"] == 1/2];
assert[edge["captureTime"] == Infinity];
assert[InvertedOscillator[2,0,1,1,1]["status"] == "escaping"];
assert[InvertedOscillator[2,0,0,1,1] === $Failed];
assert[InvertedOscillator[2,0,1,1,-1] === $Failed];
(* Neither a very short pulse nor adjacent machine inputs count as zero. *)
assert[Abs[InvertedOscillator[1.,0.,1.,1.*^20,5.*^-21]["v"] + .5] < 10^-12];
assert[InvertedOscillator[1/2,0,2,4,Log[2]/2-10^-30]["force"] == 4];
assert[InvertedOscillator[1.+2.^-52,0.,1.,1.,35.]["status"] == "escaping"];
assert[InvertedOscillator[1.-2.^-52,0.,1.,1.,35.]["status"] == "recoverable"];
Do[
  start = InvertedOscillator[s 2.*^-100,0.,1.*^-150,1.,0.];
  assert[Abs[start["captureTime"]/(2.*^-250)-1] < 10^-12];
  assert[start["force"] == s];
  pulse = InvertedOscillator[s 2.*^-100,0.,1.*^-150,1.,1.*^-251];
  assert[Abs[pulse["x"]/(2.*^-100)-s] < 10^-12];
  assert[Abs[pulse["v"]/(1.*^-251)+s] < 10^-12];
  assert[Abs[pulse["growing"]/(9.5*^-101)-s] < 10^-12];
  stop = InvertedOscillator[s 2.*^-100,0.,1.*^-150,1.,start["captureTime"]];
  assert[stop["force"] == 0 && stop["growing"] == 0];
  assert[Abs[stop["x"]/(2.*^-100)-s] < 10^-12];
  assert[Abs[stop["v"]/(2.*^-250)+s] < 10^-12],
  {s, {-1,1}}];
assert[Abs[InvertedOscillator[0.,1.,1.,1.*^20,2.*^-20]["x"]/(5.*^-21)-1] < 10^-12];
assert[InvertedOscillator[2.*^-100,0.,1.,1.*^300,0.] === $Failed];
Print["Bounded control checks passed"];
