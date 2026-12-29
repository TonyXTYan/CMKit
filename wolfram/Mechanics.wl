(* Symbolically differentiable L[t,q,v] or H[t,q,p], evaluated at real inputs. *)
BeginPackage["CMKit`Mechanics`"];
EulerLagrange::usage = "EulerLagrange[L,t,q,v,Q] returns mass matrix, right hand side and acceleration. Q defaults to zero.";
HamiltonianField::usage = "HamiltonianField[H,t,q,p] returns Hamilton's vector field.";
LegendreTransform::usage = "LegendreTransform[L,t,q,p,guess] solves for velocity and returns v and energy.";
VariationalStep::usage = "VariationalStep[L,t,q,p,h,guess] takes a midpoint discrete Lagrangian step.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
vecQ[x_,n_] := ListQ[x] && Length[x] == n && n > 0 && VectorQ[x,realQ];
validQ[t_,q_,u_] := realQ[t] && vecQ[q,Length[q]] && vecQ[u,Length[q]];
vars[n_] := Table[Unique["z"],{n}];
grad[f_,x_] := (D[f,#]& /@ x);
jac[f_,x_] := (grad[#,x]& /@ f);
solve[a_,b_] := Module[{s},
  If[!MatrixQ[a,realQ] || !vecQ[b,Length[a]] || TrueQ[Det[a] == 0], Return[$Failed]];
  s = Quiet[LinearSolve[a,b]];
  If[vecQ[s,Length[b]],s,$Failed]
];

EulerLagrange[l_,t_,q_,v_,force_:Automatic] := Module[
  {n=Length[q],x,u,time,f,g,p,sub,mass,rhs,a},
  If[!validQ[t,q,v], Return[$Failed]];
  f = If[force === Automatic,ConstantArray[0,n],force];
  If[!vecQ[f,n], Return[$Failed]];
  x = vars[n]; u = vars[n]; time = Unique["time"];
  g = l[time,x,u]; p = grad[g,u];
  sub = Thread[Join[{time},x,u] -> Join[{t},q,v]];
  mass = jac[p,u] /. sub;
  rhs = (grad[g,x] + f - (D[#,time]& /@ p) - jac[p,x].v) /. sub;
  a = solve[mass,rhs];
  If[a === $Failed,$Failed,<|"mass"->mass,"rhs"->rhs,"acceleration"->a|>]
];

HamiltonianField[ham_,t_,q_,p_] := Module[{x,y,f,sub,a,b},
  If[!validQ[t,q,p], Return[$Failed]];
  x = vars[Length[q]]; y = vars[Length[q]];
  f = ham[t,x,y]; sub = Thread[Join[x,y] -> Join[q,p]];
  a = grad[f,y] /. sub; b = -grad[f,x] /. sub;
  If[validQ[t,a,b],<|"q"->a,"p"->b|>,$Failed]
];

(* Invert L_v − s L_q at (t+s,q+s v,v). Differentiate before substituting q+s v. *)
invert[l_,t_,q_,p_,s_,guess_] := Module[
  {n=Length[q],x,u,f,g,res,j,sub,err,step,w=N[guess],tol},
  x = vars[n]; u = vars[n]; f = l[t+s,x,u];
  sub = Thread[x -> q+s u];
  g = grad[f,x] /. sub;
  res = (grad[f,u] /. sub) - s g - p;
  j = jac[res,u];
  tol = 10.^-10 Max[1,Max[Abs[p]]];
  Catch[
    Do[
      sub = Thread[u -> w];
      err = res /. sub;
      step = solve[j /. sub,err];
      If[step === $Failed, Throw[$Failed]];
      If[Max[Abs[err]] <= tol, Throw[{w,g /. sub,l[t+s,q+s w,w]}]];
      w = w-step,
      {20}];
    $Failed
  ]
];

LegendreTransform[l_,t_,q_,p_,guess_] := Module[{z,en},
  If[!validQ[t,q,p] || !vecQ[guess,Length[q]], Return[$Failed]];
  z = invert[l,t,q,p,0,guess];
  If[z === $Failed, Return[$Failed]];
  en = p.z[[1]] - z[[3]];
  If[realQ[en],<|"v"->z[[1]],"energy"->en|>,$Failed]
];

VariationalStep[l_,t_,q_,p_,h_,guess_] := Module[{z,x,y},
  If[!validQ[t,q,p] || !vecQ[guess,Length[q]] || !realQ[h],Return[$Failed]];
  If[h == 0, Return[<|"q"->q,"p"->p|>]];
  If[!realQ[t+h] || TrueQ[(t+h/2)-t == 0] || TrueQ[(t+h/2)-(t+h) == 0],Return[$Failed]];
  z = invert[l,t,q,p,h/2,guess];
  If[z === $Failed,Return[$Failed]];
  x = q+h z[[1]]; y = p+h z[[2]];
  If[validQ[t,x,y],<|"q"->x,"p"->y|>,$Failed]
];
End[];
EndPackage[];
