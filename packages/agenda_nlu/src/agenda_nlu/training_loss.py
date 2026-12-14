"""Loss for joint intent classification and BIO tagging."""

from torch import Tensor
from torch.nn import functional as F


def joint_intent_bio_loss(
    intent_logits: Tensor,
    bio_logits: Tensor,
    intent_targets: Tensor,
    bio_targets: Tensor,
    intent_names: tuple[str, ...],
    *,
    intent_weights: Tensor | None = None,
) -> Tensor:
    """Train rejection on intent alone and average BIO over supervised tokens."""
    intent_loss = F.cross_entropy(intent_logits, intent_targets, weight=intent_weights)
    supervised_tokens = bio_targets != -100
    if "OUT_OF_SCOPE" in intent_names:
        rejection_id = intent_names.index("OUT_OF_SCOPE")
        supervised_tokens &= (intent_targets != rejection_id).unsqueeze(1)
    if not supervised_tokens.any():
        # Leave BIO gradients unset so AdamW also skips the head for this batch.
        return intent_loss
    return intent_loss + F.cross_entropy(bio_logits[supervised_tokens], bio_targets[supervised_tokens])
