export interface ProfitInput{collateralValueUsd:number;debtToRepayUsd:number;flashLoanFeeUsd:number;swapCostUsd:number;gasCostUsd:number;slippageUsd:number;otherCostsUsd?:number}
export function calculateProfit(i:ProfitInput){
 if(Object.values(i).some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0))throw new Error("All monetary inputs must be finite, non-negative numbers.");
 const grossProfitUsd=i.collateralValueUsd-i.debtToRepayUsd;
 const totalCostUsd=i.flashLoanFeeUsd+i.swapCostUsd+i.gasCostUsd+i.slippageUsd+(i.otherCostsUsd??0);
 const netProfitUsd=grossProfitUsd-totalCostUsd;
 return {grossProfitUsd,totalCostUsd,netProfitUsd,profitable:netProfitUsd>0};
}
