//! A frame's description fed straight into XXH3-128 as it is serialized: numbers as their bits, names as their
//! index, nothing formatted as text. Hashing a frame through its `Debug` text (the web bake's `protocol::frame_key`)
//! cost 155 ms a frame on 56,320 stars against 30 ms to sample it (BEAR-PC), more than painting it.

use serde::ser::{self, Serialize};
use xxhash_rust::xxh3::Xxh3Default;

pub(super) struct Hasher<'a>(pub(super) &'a mut Xxh3Default);

/// A value that does not serialize (`#[serde(skip)]` on a variant): the hash would stop short of the frame, so the
/// frame gets no key.
#[derive(Debug)]
pub(super) struct Unkeyed;

impl std::fmt::Display for Unkeyed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("part of the frame does not serialize")
    }
}

impl std::error::Error for Unkeyed {}

impl ser::Error for Unkeyed {
    fn custom<T: std::fmt::Display>(_: T) -> Self {
        Unkeyed
    }
}

impl Hasher<'_> {
    fn tag(&mut self, t: u8) {
        self.0.update(&[t]);
    }

    fn len(&mut self, n: usize) {
        self.0.update(&(n as u64).to_le_bytes());
    }
}

macro_rules! number {
    ($($name:ident: $t:ty),*) => {
        $(fn $name(self, v: $t) -> Result<(), Unkeyed> {
            self.0.update(&v.to_le_bytes());
            Ok(())
        })*
    };
}

impl<'a, 'b> ser::Serializer for &'a mut Hasher<'b> {
    type Ok = ();
    type Error = Unkeyed;
    type SerializeSeq = Self;
    type SerializeTuple = Self;
    type SerializeTupleStruct = Self;
    type SerializeTupleVariant = Self;
    type SerializeMap = Self;
    type SerializeStruct = Self;
    type SerializeStructVariant = Self;

    number!(serialize_i8: i8, serialize_i16: i16, serialize_i32: i32, serialize_i64: i64, serialize_i128: i128,
        serialize_u8: u8, serialize_u16: u16, serialize_u32: u32, serialize_u64: u64, serialize_u128: u128,
        serialize_f32: f32, serialize_f64: f64);

    fn serialize_bool(self, v: bool) -> Result<(), Unkeyed> {
        self.tag(v as u8);
        Ok(())
    }
    fn serialize_char(self, v: char) -> Result<(), Unkeyed> {
        self.0.update(&(v as u32).to_le_bytes());
        Ok(())
    }
    fn serialize_str(self, v: &str) -> Result<(), Unkeyed> {
        self.len(v.len());
        self.0.update(v.as_bytes());
        Ok(())
    }
    fn serialize_bytes(self, v: &[u8]) -> Result<(), Unkeyed> {
        self.len(v.len());
        self.0.update(v);
        Ok(())
    }
    fn serialize_none(self) -> Result<(), Unkeyed> {
        self.tag(0);
        Ok(())
    }
    fn serialize_some<T: ?Sized + Serialize>(self, v: &T) -> Result<(), Unkeyed> {
        self.tag(1);
        v.serialize(self)
    }
    fn serialize_unit(self) -> Result<(), Unkeyed> {
        Ok(())
    }
    fn serialize_unit_struct(self, _: &'static str) -> Result<(), Unkeyed> {
        Ok(())
    }
    fn serialize_unit_variant(
        self,
        _: &'static str,
        i: u32,
        _: &'static str,
    ) -> Result<(), Unkeyed> {
        self.serialize_u32(i)
    }
    fn serialize_newtype_struct<T: ?Sized + Serialize>(
        self,
        _: &'static str,
        v: &T,
    ) -> Result<(), Unkeyed> {
        v.serialize(self)
    }
    fn serialize_newtype_variant<T: ?Sized + Serialize>(
        self,
        _: &'static str,
        i: u32,
        _: &'static str,
        v: &T,
    ) -> Result<(), Unkeyed> {
        self.0.update(&i.to_le_bytes());
        v.serialize(self)
    }
    fn serialize_seq(self, len: Option<usize>) -> Result<Self, Unkeyed> {
        // a sequence of unknown length ends with a mark instead (`end`)
        match len {
            Some(n) => self.len(n),
            None => self.tag(2),
        }
        Ok(self)
    }
    fn serialize_tuple(self, _: usize) -> Result<Self, Unkeyed> {
        Ok(self)
    }
    fn serialize_tuple_struct(self, _: &'static str, _: usize) -> Result<Self, Unkeyed> {
        Ok(self)
    }
    fn serialize_tuple_variant(
        self,
        _: &'static str,
        i: u32,
        _: &'static str,
        _: usize,
    ) -> Result<Self, Unkeyed> {
        self.0.update(&i.to_le_bytes());
        Ok(self)
    }
    fn serialize_map(self, len: Option<usize>) -> Result<Self, Unkeyed> {
        self.serialize_seq(len)
    }
    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Self, Unkeyed> {
        Ok(self)
    }
    fn serialize_struct_variant(
        self,
        _: &'static str,
        i: u32,
        _: &'static str,
        _: usize,
    ) -> Result<Self, Unkeyed> {
        self.0.update(&i.to_le_bytes());
        Ok(self)
    }
}

macro_rules! compound {
    ($($trait:ident :: $method:ident),*) => {
        $(impl ser::$trait for &mut Hasher<'_> {
            type Ok = ();
            type Error = Unkeyed;
            fn $method<T: ?Sized + Serialize>(&mut self, v: &T) -> Result<(), Unkeyed> {
                v.serialize(&mut **self)
            }
            fn end(self) -> Result<(), Unkeyed> {
                self.tag(3);
                Ok(())
            }
        })*
    };
}

compound!(
    SerializeSeq::serialize_element,
    SerializeTuple::serialize_element,
    SerializeTupleStruct::serialize_field,
    SerializeTupleVariant::serialize_field
);

impl ser::SerializeMap for &mut Hasher<'_> {
    type Ok = ();
    type Error = Unkeyed;
    fn serialize_key<T: ?Sized + Serialize>(&mut self, k: &T) -> Result<(), Unkeyed> {
        k.serialize(&mut **self)
    }
    fn serialize_value<T: ?Sized + Serialize>(&mut self, v: &T) -> Result<(), Unkeyed> {
        v.serialize(&mut **self)
    }
    fn end(self) -> Result<(), Unkeyed> {
        self.tag(3);
        Ok(())
    }
}

impl ser::SerializeStruct for &mut Hasher<'_> {
    type Ok = ();
    type Error = Unkeyed;
    fn serialize_field<T: ?Sized + Serialize>(
        &mut self,
        _: &'static str,
        v: &T,
    ) -> Result<(), Unkeyed> {
        v.serialize(&mut **self)
    }
    fn skip_field(&mut self, _: &'static str) -> Result<(), Unkeyed> {
        // a field left out is not the same as one written as its default
        self.tag(4);
        Ok(())
    }
    fn end(self) -> Result<(), Unkeyed> {
        self.tag(3);
        Ok(())
    }
}

impl ser::SerializeStructVariant for &mut Hasher<'_> {
    type Ok = ();
    type Error = Unkeyed;
    fn serialize_field<T: ?Sized + Serialize>(
        &mut self,
        _: &'static str,
        v: &T,
    ) -> Result<(), Unkeyed> {
        v.serialize(&mut **self)
    }
    fn skip_field(&mut self, _: &'static str) -> Result<(), Unkeyed> {
        self.tag(4);
        Ok(())
    }
    fn end(self) -> Result<(), Unkeyed> {
        self.tag(3);
        Ok(())
    }
}
