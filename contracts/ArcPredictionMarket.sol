// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract ArcPredictionMarket {
    enum Outcome {
        Unresolved,
        Yes,
        No
    }

    struct Market {
        string question;
        string category;
        address creator;
        uint64 closesAt;
        uint64 resolvedAt;
        uint256 totalYesStake;
        uint256 totalNoStake;
        bool resolved;
        bool refundOnly;
        Outcome outcome;
    }

    struct Position {
        uint256 yesStake;
        uint256 noStake;
        bool claimed;
    }

    uint256 public marketCount;

    mapping(uint256 => Market) private markets;
    mapping(uint256 => mapping(address => Position)) private positions;

    event MarketCreated(
        uint256 indexed marketId,
        address indexed creator,
        string question,
        string category,
        uint64 closesAt
    );
    event PredictionPlaced(
        uint256 indexed marketId,
        address indexed predictor,
        bool supportYes,
        uint256 amount
    );
    event MarketResolved(
        uint256 indexed marketId,
        Outcome outcome,
        bool refundOnly
    );
    event RewardsClaimed(
        uint256 indexed marketId,
        address indexed predictor,
        uint256 payout
    );

    error MarketDoesNotExist();
    error MarketAlreadyResolved();
    error MarketStillOpen();
    error MarketClosed();
    error InvalidCloseTime();
    error InvalidQuestion();
    error InvalidAmount();
    error NotCreator();
    error NothingToClaim();
    error AlreadyClaimed();

    receive() external payable {
        revert("Use placePrediction");
    }

    function createMarket(
        string calldata question,
        string calldata category,
        uint64 closesAt
    ) external returns (uint256 marketId) {
        if (bytes(question).length == 0) revert InvalidQuestion();
        if (closesAt <= block.timestamp) revert InvalidCloseTime();

        marketId = marketCount;
        marketCount += 1;

        markets[marketId] = Market({
            question: question,
            category: category,
            creator: msg.sender,
            closesAt: closesAt,
            resolvedAt: 0,
            totalYesStake: 0,
            totalNoStake: 0,
            resolved: false,
            refundOnly: false,
            outcome: Outcome.Unresolved
        });

        emit MarketCreated(marketId, msg.sender, question, category, closesAt);
    }

    function placePrediction(uint256 marketId, bool supportYes) external payable {
        Market storage market = _requireMarket(marketId);

        if (msg.value == 0) revert InvalidAmount();
        if (block.timestamp >= market.closesAt) revert MarketClosed();
        if (market.resolved) revert MarketAlreadyResolved();

        Position storage position = positions[marketId][msg.sender];
        if (supportYes) {
            position.yesStake += msg.value;
            market.totalYesStake += msg.value;
        } else {
            position.noStake += msg.value;
            market.totalNoStake += msg.value;
        }

        emit PredictionPlaced(marketId, msg.sender, supportYes, msg.value);
    }

    function resolveMarket(uint256 marketId, bool yesWon) external {
        Market storage market = _requireMarket(marketId);

        if (msg.sender != market.creator) revert NotCreator();
        if (market.resolved) revert MarketAlreadyResolved();
        if (block.timestamp < market.closesAt) revert MarketStillOpen();

        market.resolved = true;
        market.resolvedAt = uint64(block.timestamp);
        market.outcome = yesWon ? Outcome.Yes : Outcome.No;

        if ((yesWon && market.totalYesStake == 0) || (!yesWon && market.totalNoStake == 0)) {
            market.refundOnly = true;
        }

        emit MarketResolved(marketId, market.outcome, market.refundOnly);
    }

    function claim(uint256 marketId) external returns (uint256 payout) {
        Market storage market = _requireMarket(marketId);
        Position storage position = positions[marketId][msg.sender];

        if (!market.resolved) revert MarketStillOpen();
        if (position.claimed) revert AlreadyClaimed();

        payout = previewClaimPayout(marketId, msg.sender);
        if (payout == 0) revert NothingToClaim();

        position.claimed = true;

        (bool success, ) = payable(msg.sender).call{value: payout}("");
        require(success, "Native transfer failed");

        emit RewardsClaimed(marketId, msg.sender, payout);
    }

    function previewClaimPayout(uint256 marketId, address user) public view returns (uint256 payout) {
        Market storage market = _requireMarket(marketId);
        Position storage position = positions[marketId][user];

        if (!market.resolved || position.claimed) {
            return 0;
        }

        uint256 totalStake = position.yesStake + position.noStake;
        if (totalStake == 0) {
            return 0;
        }

        if (market.refundOnly) {
            return totalStake;
        }

        uint256 totalPool = market.totalYesStake + market.totalNoStake;

        if (market.outcome == Outcome.Yes && position.yesStake > 0) {
            return (totalPool * position.yesStake) / market.totalYesStake;
        }

        if (market.outcome == Outcome.No && position.noStake > 0) {
            return (totalPool * position.noStake) / market.totalNoStake;
        }

        return 0;
    }

    function getMarket(
        uint256 marketId
    )
        external
        view
        returns (
            string memory question,
            string memory category,
            address creator,
            uint64 closesAt,
            uint64 resolvedAt,
            uint256 totalYesStake,
            uint256 totalNoStake,
            bool resolved,
            bool refundOnly,
            Outcome outcome
        )
    {
        Market storage market = _requireMarket(marketId);
        return (
            market.question,
            market.category,
            market.creator,
            market.closesAt,
            market.resolvedAt,
            market.totalYesStake,
            market.totalNoStake,
            market.resolved,
            market.refundOnly,
            market.outcome
        );
    }

    function getPosition(
        uint256 marketId,
        address user
    )
        external
        view
        returns (uint256 yesStake, uint256 noStake, bool claimed, uint256 totalStake)
    {
        _requireMarket(marketId);
        Position storage position = positions[marketId][user];
        return (
            position.yesStake,
            position.noStake,
            position.claimed,
            position.yesStake + position.noStake
        );
    }

    function _requireMarket(uint256 marketId) private view returns (Market storage market) {
        if (marketId >= marketCount) revert MarketDoesNotExist();
        market = markets[marketId];
    }
}
