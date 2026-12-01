//! Randomness from the operating system, for anything someone mustn't guess or steer.

/// `bytes` random bytes, as twice as many hex digits.
pub fn hex(bytes: usize) -> Result<String, getrandom::Error> {
    let mut buffer = vec![0u8; bytes];
    getrandom::fill(&mut buffer)?;
    Ok(buffer.iter().map(|b| format!("{b:02x}")).collect())
}

/// Heads or tails.
pub fn coin() -> Result<bool, getrandom::Error> {
    let mut byte = [0u8];
    getrandom::fill(&mut byte)?;
    Ok(byte[0] & 1 == 1)
}

/// A number from 0 up to but not including `n`, each as likely as any other.
pub fn below(n: u64) -> Result<u64, getrandom::Error> {
    assert!(n > 0, "there's no number below 0");
    // The draws at the very top, which would make the low numbers a little likelier, are redone.
    let fair = u64::MAX - u64::MAX % n;
    loop {
        let mut bytes = [0u8; 8];
        getrandom::fill(&mut bytes)?;
        let drawn = u64::from_le_bytes(bytes);
        if drawn < fair {
            return Ok(drawn % n);
        }
    }
}
