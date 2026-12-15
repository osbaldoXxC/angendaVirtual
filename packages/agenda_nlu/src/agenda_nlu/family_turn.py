"""Optional family-selected classifier. No request may choose the model."""
from .text_turn import main


if __name__ == "__main__":
    main(family_model=True)
