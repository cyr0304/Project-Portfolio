class IntakeError(Exception):
    """Only fixed, privacy-safe codes may be emitted to logs."""

    def __init__(self, code):
        self.code = code
        super().__init__(code)
