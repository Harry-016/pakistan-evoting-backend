// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

contract EVT is ERC20, ERC20Burnable, Ownable {

    constructor()
        ERC20("E Voting Token", "EVT")
        Ownable(msg.sender)
    {
        _mint(msg.sender, 1000000 * 10 ** decimals());
    }

    // Give exactly 1 EVT to a voter
    function mint(address voter) external onlyOwner {
        _mint(voter, 1 * 10 ** decimals());
    }

    // Allow eVotingSystem to burn voter's 1 EVT
    function burn(
        address from,
        uint256 amount
    ) external onlyOwner {
        _burn(from, amount);
    }
}