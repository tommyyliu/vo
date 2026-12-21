//! How often one address may ask for what costs the site something each time and takes no account:
//! being made a guest, which uses up one of the names there are (`names`); trying or setting a
//! password, which is slow to hash and may be a guess at someone's; and being sent an email, from
//! a quota everyone shares.
//!
//! An address has an allowance of each: many at once, as people may share an address, and then one
//! more every so often. They're counted in memory, so a restart gives everyone theirs back.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::{ConnectInfo, FromRequestParts};
use axum::http::request::Parts;
use tokio::time::Instant;

use crate::errors::{ApiError, ApiResult, internal};

#[derive(Clone)]
pub struct Limits {
    pub guests: Allowance,
    pub passwords: Allowance,
    pub emails: Allowance,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            guests: Allowance::new(50, Duration::from_secs(2 * 60)),
            passwords: Allowance::new(30, Duration::from_secs(30)),
            emails: Allowance::new(10, Duration::from_secs(30 * 60)),
        }
    }
}

/// So many of something at once for each address, then one more every so often.
#[derive(Clone)]
pub struct Allowance {
    at_once: u32,
    every: Duration,
    /// When each address has all of its allowance back: one not here has it already.
    whole_at: Arc<Mutex<HashMap<Address, Instant>>>,
}

impl Allowance {
    fn new(at_once: u32, every: Duration) -> Self {
        Self {
            at_once,
            every,
            whole_at: Arc::default(),
        }
    }

    /// Takes one from `address`'s allowance, or refuses if there's none left.
    pub fn take(&self, address: Address) -> ApiResult<()> {
        let now = Instant::now();
        let mut whole_at = self.whole_at.lock().expect("no panic while holding it");
        // Rather than grow, it first forgets every address that has all of its allowance back.
        if whole_at.len() == whole_at.capacity() {
            whole_at.retain(|_, whole| *whole > now);
        }
        let whole = whole_at.entry(address).or_insert(now);
        // One taken puts off when it's whole again by the time one takes to come back.
        let put_off = (*whole).max(now) + self.every;
        if put_off > now + self.at_once * self.every {
            return Err(ApiError::TooOften);
        }
        *whole = put_off;
        Ok(())
    }
}

/// Where a request is from, as the limits count it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Address(IpAddr);

impl From<IpAddr> for Address {
    /// A home or a phone has 2⁶⁴ IPv6 addresses to itself, the same in their first half, so those
    /// count as one.
    fn from(ip: IpAddr) -> Self {
        Self(match ip.to_canonical() {
            IpAddr::V6(ip) => IpAddr::V6((ip.to_bits() >> 64 << 64).into()),
            ip => ip,
        })
    }
}

impl<S: Send + Sync> FromRequestParts<S> for Address {
    type Rejection = ApiError;

    /// Caddy passes everything on from loopback, and says who it's from in X-Forwarded-For, in
    /// place of anything they sent there themselves. Without Caddy, as in development, it's from
    /// whoever connected.
    async fn from_request_parts(parts: &mut Parts, state: &S) -> ApiResult<Self> {
        let passed_on = parts
            .headers
            .get("x-forwarded-for")
            .and_then(|from| from.to_str().ok()?.parse::<IpAddr>().ok());
        if let Some(from) = passed_on {
            return Ok(from.into());
        }
        let ConnectInfo(from) = ConnectInfo::<SocketAddr>::from_request_parts(parts, state)
            .await
            .map_err(internal)?;
        Ok(from.ip().into())
    }
}

#[cfg(test)]
mod tests {
    use std::net::IpAddr;
    use std::time::Duration;

    use super::{Address, Allowance};
    use crate::errors::ApiError;

    const EVERY: Duration = Duration::from_secs(60);

    fn address(ip: &str) -> Address {
        ip.parse::<IpAddr>().unwrap().into()
    }

    #[tokio::test(start_paused = true)]
    async fn an_address_has_so_many_at_once_then_one_more_every_so_often() {
        let allowance = Allowance::new(3, EVERY);
        let (one, other) = (address("192.0.2.1"), address("192.0.2.2"));
        for _ in 0..3 {
            assert_eq!(allowance.take(one), Ok(()));
        }
        assert_eq!(allowance.take(one), Err(ApiError::TooOften));
        assert_eq!(allowance.take(other), Ok(()), "another has its own");

        tokio::time::advance(EVERY).await;
        assert_eq!(allowance.take(one), Ok(()));
        assert_eq!(allowance.take(one), Err(ApiError::TooOften), "one more");

        tokio::time::advance(10 * EVERY).await;
        for _ in 0..3 {
            assert_eq!(allowance.take(one), Ok(()), "never more than at first");
        }
        assert_eq!(allowance.take(one), Err(ApiError::TooOften));
    }

    #[tokio::test(start_paused = true)]
    async fn an_address_with_its_whole_allowance_is_forgotten() {
        let allowance = Allowance::new(1, EVERY);
        for host in 0..200 {
            allowance.take(address(&format!("192.0.2.{host}"))).unwrap();
            tokio::time::advance(EVERY).await;
        }
        assert!(allowance.whole_at.lock().unwrap().len() < 10);
    }

    #[test]
    fn addresses_one_home_has_count_as_one() {
        assert_eq!(address("2001:db8:1:2::3"), address("2001:db8:1:2:a:b:c:d"));
        assert_ne!(address("2001:db8:1:2::3"), address("2001:db8:1:3::3"));
        assert_eq!(address("::ffff:192.0.2.1"), address("192.0.2.1"));
    }
}
