(* Body angular velocity and scalar-first body-to-world quaternion. *)
BeginPackage["CMKit`Rigid`"];
RigidDerivative::usage = "RigidDerivative[state,inertia,torque] gives Euler and quaternion rates.";
RigidStep::usage = "RigidStep[state,dt,inertia,torque] advances with RK4 and normalises.";
RigidInvariants::usage = "RigidInvariants[state,inertia] gives energy and world angular momentum.";
BorisStep::usage = "BorisStep[x,v,dt,chargeToMass,e,b] advances position and velocity.";
Begin["`Private`"];
realQ[x_] := NumberQ[N[x]] && TrueQ[Im[N[x]] == 0];
vecQ[x_, n_:3] := ListQ[x] && Length[x] == n && VectorQ[x, realQ];
validQ[z_,mom_] := vecQ[z,7] && vecQ[mom] && Min[mom] > 0 && Norm[Drop[z,3]] > 0;
unit[z_] := Join[Take[z,3], Drop[z,3]/Norm[Drop[z,3]]];
rate[z_,mom_,tau_] := Module[{w=Take[z,3],u=Drop[z,4]},
  Join[(tau - Cross[w,mom w])/mom, {-u.w/2}, (z[[4]] w + Cross[u,w])/2]];

RigidDerivative[z_,mom_,tau_:{0,0,0}] := Module[{r},
  If[!validQ[z,mom] || !vecQ[tau], Return[$Failed]];
  r = rate[z,mom,tau]; If[vecQ[r,7], r, $Failed]];

RigidStep[z_,h_,mom_,tau_:{0,0,0}] := Module[{s,a,b,c,d,result},
  If[!validQ[z,mom] || !vecQ[tau] || !realQ[h], Return[$Failed]];
  s = unit[z];
  a = rate[s,mom,tau]; b = rate[s+h a/2,mom,tau];
  c = rate[s+h b/2,mom,tau]; d = rate[s+h c,mom,tau];
  result = s+h (a+2 b+2 c+d)/6;
  If[validQ[result,mom], unit[result], $Failed]];

RigidInvariants[z_,mom_] := Module[{s,w,u,body,world,energy},
  If[!validQ[z,mom], Return[$Failed]];
  s = unit[z]; w = Take[s,3]; u = Drop[s,4]; body = mom w;
  world = body + 2 Cross[u,Cross[u,body]+s[[4]] body];
  energy = w.body/2;
  If[vecQ[world] && realQ[energy], <|"energy"->energy,"angularMomentum"->world|>, $Failed]];

BorisStep[x_,v_,h_,ratio_,e_,b_] := Module[{a,t,minus,prime,after,y},
  If[!And@@(vecQ /@ {x,v,e,b}) || !realQ[h] || !realQ[ratio], Return[$Failed]];
  a = h ratio/2; t = a b;
  minus = v+a e; prime = minus+Cross[minus,t];
  after = minus + Cross[prime,2 t/(1+t.t)] + a e;
  y = x + h (v+after)/2;
  If[vecQ[y] && vecQ[after], <|"x"->y,"v"->after|>, $Failed]];
End[];
EndPackage[];
