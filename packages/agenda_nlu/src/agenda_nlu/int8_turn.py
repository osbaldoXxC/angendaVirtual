"""Server-selected quantized experimental runtime."""
from .text_turn import main


if __name__ == "__main__":
    main(int8=True)
