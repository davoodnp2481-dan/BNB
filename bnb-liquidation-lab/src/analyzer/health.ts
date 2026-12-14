// Indicative display metric only; NOT Venus liquidation eligibility.
export function indicativeCollateralRatio(c:number,d:number):number|null{
 if(![c,d].every(Number.isFinite)||c<0||d<0)throw new Error("Values must be finite and non-negative.");
 return d===0?null:c/d;
}
