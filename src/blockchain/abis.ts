export const COMPTROLLER_ABI = [
  'function getAllMarkets() view returns (address[])',
  'function liquidatorContract() view returns (address)',
  'function oracle() view returns (address)',
  'function closeFactorMantissa() view returns (uint256)',
  'function liquidationIncentiveMantissa() view returns (uint256)',
  'function getAccountLiquidity(address account) view returns (uint256 err, uint256 liquidity, uint256 shortfall)',
  'function getAssetsIn(address account) view returns (address[])',
  // declared non-view on purpose: always invoked with staticCall (eth_call), works for view and non-view implementations
  'function liquidateBorrowAllowed(address vTokenBorrowed, address vTokenCollateral, address liquidator, address borrower, uint256 repayAmount) returns (uint256)',
  // Only the first 4 return values are declared; newer Diamond Comptroller versions return more and ethers ignores the rest.
  'function markets(address vToken) view returns (bool isListed, uint256 collateralFactorMantissa, bool isVenus, uint256 liquidationThresholdMantissa)',
  'function liquidateCalculateSeizeTokens(address vTokenBorrowed, address vTokenCollateral, uint256 actualRepayAmount) view returns (uint256 err, uint256 seizeTokens)',
];
export const LIQUIDATOR_ABI = ['function treasuryPercentMantissa() view returns (uint256)'];
export const VTOKEN_ABI = [
  'function symbol() view returns (string)',
  'function underlying() view returns (address)',
  'function getAccountSnapshot(address account) view returns (uint256 err, uint256 vTokenBalance, uint256 borrowBalance, uint256 exchangeRateMantissa)',
  'function protocolSeizeShareMantissa() view returns (uint256)',
  'event Borrow(address borrower, uint256 borrowAmount, uint256 accountBorrows, uint256 totalBorrows)',
];
export const ORACLE_ABI = ['function getUnderlyingPrice(address vToken) view returns (uint256)'];
export const ERC20_ABI = [
  'function symbol() view returns (string)', 'function decimals() view returns (uint8)', 'function balanceOf(address) view returns (uint256)',
];
