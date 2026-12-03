// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @title HyperSpace (HYPERSPACE)
/// @notice Native utility token of the HyperSpace app, deployed as a plain
///         ERC-20 on HyperEVM.
/// @dev    Fixed supply: all 100,000,000 tokens are minted once, in the
///         constructor, to the allocation wallets passed in. There is no
///         owner, no admin, no mint function, no pause and no blacklist, so
///         the supply can only ever go down (via burn).
///         Holders can burn (used for burn-on-spend in the marketplace) and
///         approve with an EIP-2612 signature (permit) instead of a separate
///         approve transaction.
contract HyperSpaceToken is ERC20, ERC20Burnable, ERC20Permit {
    /// @notice Total supply minted at launch: 100,000,000 tokens with 18 decimals.
    uint256 public constant TOTAL_SUPPLY = 100_000_000 * 1e18;

    /// @dev Basis-point denominator: 10,000 bps = 100%.
    uint256 private constant BPS = 10_000;

    /// @notice Emitted once per allocation wallet at deploy.
    event Allocated(address indexed recipient, uint256 amount, uint256 bps);

    error LengthMismatch();
    error NoRecipients();
    error ZeroBps();
    error BpsNotFull(uint256 total);

    /// @param recipients Allocation wallets, in any order. The same address may
    ///                   appear more than once (its shares add up).
    /// @param bps        Share of TOTAL_SUPPLY for each recipient, in basis
    ///                   points. Must sum to exactly 10,000.
    constructor(address[] memory recipients, uint256[] memory bps)
        ERC20("HyperSpace", "HYPERSPACE")
        ERC20Permit("HyperSpace")
    {
        uint256 n = recipients.length;
        if (n == 0) revert NoRecipients();
        if (n != bps.length) revert LengthMismatch();

        uint256 totalBps;
        for (uint256 i; i < n; ++i) {
            if (bps[i] == 0) revert ZeroBps();
            totalBps += bps[i];
        }
        if (totalBps != BPS) revert BpsNotFull(totalBps);

        // Mint each share; the last recipient also receives any rounding dust
        // so the minted total is exactly TOTAL_SUPPLY.
        uint256 minted;
        for (uint256 i; i < n; ++i) {
            uint256 amount = i == n - 1 ? TOTAL_SUPPLY - minted : (TOTAL_SUPPLY * bps[i]) / BPS;
            minted += amount;
            // _mint reverts on the zero address (ERC20InvalidReceiver).
            _mint(recipients[i], amount);
            emit Allocated(recipients[i], amount, bps[i]);
        }
    }
}
